use strict;
use warnings;

use Cwd qw(abs_path);
use Digest::SHA qw(sha256_hex);
use Encode qw(decode FB_CROAK LEAVE_SRC);
use File::Basename qw(basename);
use File::Temp qw(tempdir);
use FindBin qw($Bin);
use JSON::PP;
use MIME::Base64 qw(encode_base64);
use Mojo::DOM;

require "$Bin/../../src/perl/render.pl";
require "$Bin/answer_cases.pl";

my ($output, @selected) = @ARGV;
die "Missing native reference output path\n" unless defined $output;
my $seed = $ENV{PG_SEED} // 1234;
die "PG_SEED must be a positive integer\n" unless $seed =~ /\A[1-9][0-9]{0,8}\z/;

my $source_root = abs_path($ENV{BIOLOGY_PROBLEMS_ROOT}) // die "Biology problems checkout is unavailable\n";
my $pg_root = abs_path($ENV{PG_ROOT}) // die "PG_ROOT is unavailable\n";
$ENV{PG_ROOT} = $pg_root;
delete $ENV{MOJO_MODE};

my $runtime = PgPages::boot();
my $profile = $ENV{PG_TEST_PROFILE} // die "Missing PG test profile\n";
my $release = $ENV{PG_TEST_RELEASE} // die "Missing PG test release\n";
my $revision = $ENV{PG_TEST_REVISION} // die "Missing PG test revision\n";
die "Expected PG $release, found $runtime->{pgRelease}\n" unless $runtime->{pgRelease} eq $release;

my %unavailable = $profile eq 'libretexts-adapt' ? (
    'problems/biochemistry-problems/enzymes/feedback_merging_pathway.pgml'   => 'CheckboxList',
    'problems/biochemistry-problems/enzymes/feedback_splitting_pathway.pgml' => 'CheckboxList',
    'problems/matching_sets/matching_from_web.pgml'                         => 'DropDown',
) : ();

my @paths = split /\r?\n/, read_bytes("$Bin/../fixtures/bpw_problems.txt");
my %listed = map { $_ => 1 } @paths;
die "Expected 94 distinct fixture paths\n" unless @paths == 94 && keys(%listed) == @paths;
die "Unknown fixture path: $_\n" for grep { !exists $listed{$_} } @selected;

my @fixtures;
my $passed = 0;
for my $path (@selected ? @selected : @paths) {
    my $fixture = eval { capture_fixture($path) };
    if ($fixture) {
        ++$passed;
    } else {
        $fixture = { path => $path, error => $@ || 'No native result' };
        warn "$path: $fixture->{error}\n";
    }
    push @fixtures, $fixture;
}

open my $report, '>:raw', $output or die "Cannot write $output: $!\n";
print {$report} JSON::PP->new->canonical->utf8->encode({
    %$runtime,
    profile => $profile,
    revision => $revision,
    seed => 0 + $seed,
    fixtures => \@fixtures,
});
close $report or die "Cannot finish writing $output: $!\n";
warn "Captured $passed of " . scalar(@fixtures) . " native PG fixtures in $output\n";
exit($passed == @fixtures ? 0 : 1);

sub read_bytes {
    my ($path) = @_;
    open my $file, '<:raw', $path or die "Cannot read $path: $!\n";
    return do { local $/; <$file> };
}

sub capture_fixture {
    my ($path) = @_;

    my $file = abs_path("$source_root/$path");
    die "Missing fixture under biology problems checkout\n"
        unless defined $file && index($file, "$source_root/") == 0 && -f $file;
    my $bytes = read_bytes($file);
    my $source = decode('UTF-8', $bytes, FB_CROAK | LEAVE_SRC);

    local $ENV{PG_TEMP_DIR} = tempdir(CLEANUP => 1);
    local $ENV{PG_FILES_DIR} = tempdir(CLEANUP => 1);
    my $request = {
        source => $source, filename => basename($path), seed => 0 + $seed,
        action => 'render', answers => [], instructor => 1, showHints => 1,
    };

    my $fixture = {
        path => $path,
        sourceSha256 => sha256_hex($bytes),
        environmentPaths => {
            pgRoot => $pg_root,
            tempDirectory => $ENV{PG_TEMP_DIR},
            filesDirectory => $ENV{PG_FILES_DIR},
        },
        cases => [],
    };

    my $missing = $unavailable{$path};
    my $pg = eval { PgPages::new_problem($request) };
    my $error = $@;
    if ($missing) {
        die "Expected $missing to be unavailable in $profile\n"
            unless $error =~ /Undefined subroutine &main::\Q$missing\E\b/;
        $fixture->{unavailableMacro} = $missing;
        return $fixture;
    }
    die $error unless $pg;

    $fixture->{render} = normalize_result($pg);
    my $candidates = PgPages::NativeCases::answer_cases($path, $pg);
    $pg->free;

    for my $case (@$candidates) {
        my $label = $case->{label};
        my $pg = PgPages::new_problem({ %$request, action => $case->{action}, answers => $case->{answers} });
        my $result = normalize_result($pg);
        $pg->free;
        my $score = $result->{score};
        die "Native result did not contain an overall score\n" unless defined $score;
        next if $label eq 'partial' && !($score > 0 && $score < 1);

        if ($label eq 'correct' && $score != 1) {
            if ($path eq 'webwork_examples/ordering_entropy.pg' && $profile eq 'libretexts-adapt') {
                check_legacy_ordering_refusal($result, $case);
                $fixture->{knownNativeLimitation} = 'Upstream PG 2.17 filters commas in DraggableProof answers.';
                $label = 'correct-order';
            } else {
                check_graph_point_refusal($path, $result, $case);
                $fixture->{knownNativeLimitation} = 'Native GraphTool rejects the valid in-bounds point (5,4).';
                $label = 'in-bounds';
            }
        } elsif ($label eq 'incorrect') {
            die "Native accepted the incorrect fixture answer\n" if $score >= 1;
            if ($fixture->{knownNativeLimitation}) {
                if ($path eq 'webwork_examples/ordering_entropy.pg') {
                    check_legacy_ordering_refusal($result, $case);
                    $label = 'incorrect-order';
                } else {
                    check_graph_point_refusal($path, $result, $case);
                    $label = 'out-of-bounds';
                }
            }
        }
        push @{ $fixture->{cases} }, { %$case, label => $label, result => $result };
    }

    return $fixture;
}

sub check_graph_point_refusal {
    my ($path, $result, $case) = @_;
    my $value = $case->{answers}[0][1];
    my $expected = 'Place exactly one point using the point tool.';
    $expected .= "<br/>There are forbidden characters in your answer: $value<br/> \n"
        if $profile eq 'libretexts-adapt';

    # The authored custom checker double-escapes the point expression. Both real submissions are baseline behavior.
    die "Native rejected the correct fixture answer\n"
        unless $path eq 'webwork_examples/titration_buffer_graph_tool.pg'
        && $result->{score} == 0
        && ($result->{answers}{AnSwEr0001}{feedback} // '') eq $expected;
}

sub check_legacy_ordering_refusal {
    my ($result, $case) = @_;
    my $value = $case->{answers}[0][1];
    my $expected = "Unexpected character '#'<br/>There are forbidden characters in your answer: $value<br/> \n";
    die "Unexpected PG 2.17 DraggableProof grade or feedback\n"
        unless $result->{score} == 0 && ($result->{answers}{AnSwEr0001}{feedback} // '') eq $expected;
}

sub normalize_result {
    my ($pg) = @_;
    my $result = PgPages::normalize_problem($pg, 1);
    my $dom = Mojo::DOM->new($result->{bodyHtml});
    my %seen;
    for my $image ($dom->find('img[src]')->each) {
        my $url = $image->attr('src');
        next unless $url =~ m{\A/pg_files/tmp/+(images/[\w-]+\.png)\z};
        my $name = $1;
        next if $seen{$name}++;
        push @{ $result->{assets} }, {
            name => $name,
            base64 => encode_base64(read_bytes("$ENV{PG_TEMP_DIR}/$name"), ''),
            mime => 'image/png',
        };
    }
    return $result;
}

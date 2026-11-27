package PgPages;

use strict;
use warnings;
use JSON::PP qw(decode_json encode_json);

sub boot {
    local $ENV{MOJO_MODE};
    delete $ENV{MOJO_MODE};
    require WWSafe;
    my $safe = WWSafe->new;
    die "PG's operation mask did not evaluate arithmetic: $@\n" unless ($safe->reval('6 * 7') // 0) == 42;
    require WeBWorK::PG;
    require PGcore;
    die "PG could not read its VERSION file.\n" unless $ENV{PG_VERSION} && $ENV{PG_VERSION} ne 'unknown';
    return { pgRelease => $ENV{PG_VERSION}, perl => "$^V" };
}

sub problem_messages {
    my ($messages) = @_;
    return () unless defined $messages;
    return grep { defined && length } @$messages if ref $messages eq 'ARRAY';
    return "$messages" if !ref $messages && length $messages;
    return ();
}

sub render_failure {
    my ($problem) = @_;
    my @errors = problem_messages($problem->{errors});
    my @warnings = (
        problem_messages($problem->{warnings}),
        problem_messages($problem->{pgcore}{WARNING_messages}),
    );
    my $details = join "\n", @errors, @warnings;
    return {
        message  => "PG could not render the problem.\n$details\n",
        errors   => \@errors,
        warnings => \@warnings,
    };
}

sub new_problem {
    my ($request) = @_;
    local $ENV{MOJO_MODE};
    delete $ENV{MOJO_MODE};
    require WeBWorK::PG;

    my %answers;
    for my $entry (@{ $request->{answers} // [] }) {
        my ($name, $value) = @$entry;
        if (!exists $answers{$name}) {
            $answers{$name} = $value;
        } elsif (ref $answers{$name}) {
            push @{ $answers{$name} }, $value;
        } else {
            $answers{$name} = [ $answers{$name}, $value ];
        }
    }

    my $action = $request->{action} // 'render';
    my $preview = $action eq 'preview';
    my $submit = $action eq 'submit';
    $answers{previewAnswers} = 1 if $preview;
    $answers{submitAnswers} = 1 if $submit;
    $answers{answersSubmitted} = 1 if $preview || $submit;

    my $source = $request->{source};
    my $is_instructor = $request->{instructor} ? 1 : 0;
    my $files = $ENV{PG_FILES_DIR} // '/workspace/input';
    # The worker deadline replaces the native wrapper's process alarm on WASI.
    my $constructor = $ENV{PG_PAGES_BROWSER} ? 'new_helper' : 'new';
    my $problem = WeBWorK::PG->$constructor(
        r_source               => \$source,
        sourceFilePath         => $request->{filename},
        problemSeed            => $request->{seed},
        displayMode            => 'MathJax',
        processAnswers         => 1,
        templateDirectory      => "$files/",
        htmlDirectory          => "$files/",
        htmlURL                => '/workspace/input/',
        tempDirectory          => $ENV{PG_TEMP_DIR} // '/workspace/tmp',
        tempURL                => '/pg_files/tmp/',
        inputs_ref             => \%answers,
        isInstructor           => $is_instructor,
        showHints              => $request->{showHints} ? 1 : 0,
        showSolutions          => $is_instructor,
        showFeedback           => $preview || $submit,
        showAttemptAnswers     => $preview || $submit,
        showAttemptPreviews    => $preview || $submit,
        showAttemptResults     => $submit,
        useMathQuill           => 0,
        useMathView            => 0,
    );
    if ($problem->{flags}{error_flag} || !length($problem->{body_text} // '')) {
        my $failure = render_failure($problem);
        $problem->free;
        die bless $failure, 'PgPages::RenderFailure' if $ENV{PG_PAGES_BROWSER};
        die $failure->{message};
    }
    return $problem;
}

sub normalize_problem {
    my ($problem, $include_correct) = @_;
    my %answers;
    for my $name (keys %{ $problem->{answers} }) {
        my $answer = $problem->{answers}{$name};
        my $data = {
            score         => 0 + ($answer->{score} // 0),
            studentAnswer => '' . ($answer->{student_ans} // ''),
            feedback      => '' . ($answer->{ans_message} // ''),
            previewText   => '' . ($answer->{preview_text_string} // ''),
        };
        if ($include_correct) {
            $data->{correctAnswer} = "$answer->{correct_ans}" if defined $answer->{correct_ans};
            $data->{correctChoice} = "$answer->{correct_choice}" if defined $answer->{correct_choice};
        }
        $answers{$name} = $data;
    }

    my @warnings = grep { defined && /\S/ } $problem->{warnings}, @{ $problem->{pgcore}{WARNING_messages} // [] };
    my $result = {
        bodyHtml       => $problem->{body_text},
        headerHtml     => $problem->{head_text} // '',
        postHeaderHtml => $problem->{post_header_text} // '',
        assets         => [],
        answers        => \%answers,
        answerOrder    => [ grep { exists $answers{$_} } @{ $problem->{flags}{ANSWER_ENTRY_ORDER} // [] } ],
        warnings       => \@warnings,
        styles         => [ map { $_->{file} } @{ $problem->{flags}{extra_css_files} // [] } ],
        scripts        => [ map { $_->{file} } @{ $problem->{flags}{extra_js_files} // [] } ],
    };
    $result->{score} = 0 + $problem->{result}{score} if defined $problem->{result}{score};
    return $result;
}

sub render {
    my ($request) = @_;
    my $problem = new_problem($request);
    my $result = normalize_problem($problem, $request->{instructor});
    $problem->free;
    return $result;
}

sub browser_request {
    local $ENV{PG_ROOT} = '/pg';
    local $ENV{MOJO_NO_JSON_XS} = 1;
    local @INC = ('/adapter/lib', '/pg/lib', @INC);
    my $result = eval {
        open my $input, '<:raw', '/adapter/request.json' or die "Cannot read the PG input: $!\n";
        my $request = do { local $/; decode_json(<$input>) };
        close $input;
        defined $request->{source} ? render($request) : boot();
    };
    my $error = $@;
    binmode STDOUT, ':raw';
    $| = 1;
    if (!$result && ref $error eq 'PgPages::RenderFailure') {
        $result = { error => $error->{message}, errors => $error->{errors}, warnings => $error->{warnings} };
    }
    print 'PG_RESULT ', encode_json($result // {error => "$error"}), "\n";
}

browser_request() if $ENV{PG_PAGES_BROWSER};
1;

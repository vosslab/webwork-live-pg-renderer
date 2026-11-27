package PgPages::NativeCases;

use strict;
use warnings;

use JSON::PP qw(decode_json);
use Mojo::DOM;

my %authored_radios = (
    'problems/biochemistry-problems/PUBCHEM/AMINO_ACIDS/alanine_protonation_states.pg' => 'alanine_charge',
    'problems/biochemistry-problems/PUBCHEM/AMINO_ACIDS/histidine_protonation_states.pg' => 'protonation_state',
);

sub choice_values {
    my ($controls) = @_;

    return map { $_->attr('value') // $_->all_text }
        grep { !defined $_->attr('disabled') }
        map { $_->tag eq 'select' ? $_->find('option')->each : $_ } @$controls;
}

sub widget_values {
    my ($path, $dom) = @_;

    if ($path eq 'webwork_examples/titration_buffer_graph_tool.pg') {
        return (['{point,(5,4)}'], ['{point,(0,0)}'], undef);
    }

    if ($path eq 'webwork_examples/ordering_entropy.pg') {
        my $pool = $dom->at('.dd-bucket-pool') or die "Missing drag-and-drop pool\n";
        my $new_items = $pool->attr('data-item-list');
        my $labels = defined $new_items ? decode_json($new_items)
            : [map { $_->all_text } $pool->find('.dd-default[data-bucket-id="0"] li')->each];
        my %indices = map { $labels->[$_] => $_ } 0 .. $#$labels;
        my @ordered = @indices{'Option 1', 'Option 2', 'Option 3'};
        die "Unexpected ordering options\n" if grep { !defined $_ } @ordered;

        my $correct = defined $new_items ? '({},{' . join(',', @ordered) . '})'
            : '(-1),(' . join(',', @ordered) . ')';
        my $incorrect = defined $new_items ? '({' . join(',', 0 .. $#$labels) . '},{})'
            : '(' . join(',', 0 .. $#$labels) . '),(-1)';
        my $partial = defined $new_items ? '({},{' . join(',', @ordered[1, 0, 2]) . '})'
            : '(-1),(' . join(',', @ordered[1, 0, 2]) . ')';
        return ([$correct], [$incorrect], [$partial]);
    }

    return;
}

sub field_values {
    my ($path, $dom, $answer, $controls) = @_;

    my ($correct, $incorrect, $partial) = widget_values($path, $dom);
    return ($correct, $incorrect, $partial) if defined $correct;

    if (defined(my $choices = $answer->{correct_choices})) {
        my $values = ref $choices eq 'ARRAY' ? $choices : decode_json($choices);
        my %expected = map { $_ => 1 } @$values;
        my @available = choice_values($controls);
        my @correct = grep { $expected{$_} } @available;
        my @incorrect = grep { !$expected{$_} } @available;
        die "Checkbox answers disagree with rendered choices\n" if @correct != @$values;
        return (\@correct, \@incorrect, undef);
    }

    my $choice = $answer->{correct_choice};
    if (!defined $choice && grep { $_->tag eq 'select' } @$controls) {
        # Legacy PopUp stores the submitted option directly in correct_ans.
        $choice = $answer->{correct_ans};
    }
    if (my $name = $authored_radios{$path}) {
        $choice = $answer->{correct_ans};
        $controls = [$dom->find(qq{input[type="radio"][name="$name"]})->each];
    }
    if (defined $choice) {
        my @available = choice_values($controls);
        die "Missing correct choice '$choice'\n" unless grep { $_ eq $choice } @available;
        my ($wrong) = grep { length($_) && $_ ne '?' && $_ ne $choice } @available;
        die "No incorrect choice is available\n" unless defined $wrong;
        return ([$choice], [$wrong], undef);
    }

    my $text = $answer->{correct_ans};
    die "Missing correct answer for $answer->{ans_name}\n" unless defined $text && length $text;
    return (["$text"], ['-999999999'], undef);
}

sub answer_cases {
    my ($path, $pg) = @_;

    my %gradable = map { $_ => 1 } grep { defined $pg->{answers}{$_}{score} } keys %{ $pg->{answers} };
    return [] unless %gradable;

    my $dom = Mojo::DOM->new($pg->{body_text});
    my (%fields, @names);
    for my $el ($dom->find('input[name], select[name], textarea[name]')->each) {
        my $name = $el->attr('name');
        next unless exists $gradable{$name};
        push @names, $name unless exists $fields{$name};
        push @{ $fields{$name} }, $el;
    }
    my @missing = grep { !exists $fields{$_} } sort keys %gradable;
    die "Missing rendered answer controls: @missing\n" if @missing;

    my (@correct, @incorrect, @partially_correct);
    for my $name (@names) {
        my ($correct, $incorrect, $partial) = field_values($path, $dom, $pg->{answers}{$name}, $fields{$name});
        push @correct, map { [$name, $_] } @$correct;
        push @incorrect, map { [$name, $_] } @$incorrect;
        push @partially_correct, map { [$name, $_] } @{ $partial // ($name eq $names[0] ? $incorrect : $correct) };
    }

    return [
        { action => 'preview', label => 'correct', answers => \@correct },
        { action => 'submit', label => 'correct', answers => \@correct },
        { action => 'submit', label => 'incorrect', answers => \@incorrect },
        { action => 'submit', label => 'partial', answers => \@partially_correct },
    ];
}

1;

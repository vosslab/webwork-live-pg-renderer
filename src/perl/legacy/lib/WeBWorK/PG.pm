# SPDX-License-Identifier: GPL-3.0-or-later
# Adapted from the standalone WeBWorK::PG adapter in the retired renderer.
package WeBWorK::PG;

use strict;
use warnings;
use YAML::XS qw(LoadFile);
use WeBWorK::PG::Localize;
use WeBWorK::PG::Translator;

my $config;

sub new { return shift->new_helper(@_); }

sub new_helper {
    my ($class, %options) = @_;
    # ASVS 1.5.2: Only load the bundled configuration, outside the problem workspace.
    $config //= LoadFile($ENV{PG_PAGES_LEGACY_CONFIG} // "$ENV{PG_ROOT}/conf/pg_config.yml");
    my $macros = "$ENV{PG_ROOT}/macros";
    my $instructor = $options{isInstructor};
    my $translator = WeBWorK::PG::Translator->new;
    my $warnings = '';
    local $SIG{__WARN__} = sub { $warnings .= shift };
    my $filter = $translator->{rf_safety_filter};
    $translator->rf_safety_filter(sub {
        my ($answer) = @_;
        # PG 2.17 presents choices as a hash of CHECKED flags.
        if (ref($answer) eq 'HASH') {
            $answer = join "\0", grep { ($answer->{$_} // '') eq 'CHECKED' } sort keys %$answer;
        }
        return $filter->($answer);
    });

    for my $entry (@{$config->{modules}}) {
        my ($module, @packages) = @$entry;
        $translator->evaluate_modules($module);
        $translator->load_extra_packages(@packages) if @packages;
    }

    $translator->environment({
        %options,
        %{$config->{ansEvalDefaults}},
        %{$config->{specialPGEnvironmentVars}},
        probFileName => $options{sourceFilePath},
        displayMode => 'HTML_MathJax',
        psvn => 1,
        probNum => 1,
        setOpen => 1,
        PERSISTENCE_HASH => {},
        PROBLEM_GRADER_TO_USE => 'avg_problem_grader',
        language => 'en',
        language_subroutine => WeBWorK::PG::Localize::getLoc('en'),
        effectiveUser => 'pg_local',
        user => 'pg_local',
        studentLogin => 'pg_local',
        studentName => 'pg_local',
        studentID => 'pg_local',
        courseName => 'pg_local',
        setNumber => 1,
        permissionLevel => $instructor || $options{showHints} ? 10 : 0,
        VIEW_PROBLEM_DEBUGGING_INFO => $instructor ? 10 : 10000,
        displayHintsQ => $options{showHints},
        displaySolutionsQ => $options{showSolutions},
        ALWAYS_SHOW_HINT_PERMISSION_LEVEL => $options{showHints} ? 10 : undef,
        ALWAYS_SHOW_SOLUTION_PERMISSION_LEVEL => $options{showSolutions} ? 10 : undef,
        tempDirectory => "$options{tempDirectory}/",
        localHelpURL => '/pg_files/helpFiles/',
        # ASVS 5.3.2: Search pinned macros and use the worker's validated input and temp paths.
        pgMacrosDir => $macros,
        macrosPath => [$macros],
        htmlPath => ['.', '/pg_files'],
        imagesPath => ['.', '/pg_files/images'],
        __files__ => {
            root => $ENV{PG_ROOT},
            pg => $ENV{PG_ROOT},
            tmpl => $options{templateDirectory},
        },
    });
    $translator->initialize;
    my $macro_error = $translator->unrestricted_load("$macros/PG.pl");
    die "Unable to initialize PG 2.17: $macro_error\n" if $macro_error;
    $translator->set_mask;
    $translator->source_string($options{r_source});
    $translator->translate;

    my $flags = $translator->rh_flags;
    my ($result, $answers);
    if (!$flags->{error_flag}) {
        $translator->process_answers;
        $answers = $translator->rh_evaluated_answers;
        $flags->{ANSWER_ENTRY_ORDER} //= [keys %{$translator->rh_correct_answers}];
        my $grader = $flags->{PROBLEM_GRADER_TO_USE} || 'avg_problem_grader';
        $grader = $translator->rf_std_problem_grader if $grader eq 'std_problem_grader';
        $grader = $translator->rf_avg_problem_grader if $grader eq 'avg_problem_grader';
        $translator->rf_problem_grader($grader);
        ($result) = $translator->grade_problem(
            answers_submitted => 1,
            ANSWER_ENTRY_ORDER => $flags->{ANSWER_ENTRY_ORDER},
            %{$options{inputs_ref}},
        );
    }

    return bless {
        head_text => ${$translator->r_header},
        post_header_text => ${$translator->r_post_header},
        body_text => ${$translator->r_text},
        answers => $answers // {},
        result => $result,
        errors => $translator->errors,
        warnings => $warnings,
        flags => $flags,
        pgcore => $translator->{rh_pgcore},
    }, $class;
}

sub free {
    my ($problem) = @_;
    my $pgcore = $problem->{pgcore};
    $problem->{answers} = {};
    return unless ref($pgcore) eq 'PGcore';
    $pgcore->{OUTPUT_ARRAY} = [];
    undef $pgcore->{PG_ANSWERS_HASH}{$_} for keys %{$pgcore->{PG_ANSWERS_HASH}};
}

1;

package POSIX;
use strict;
use warnings;
use Exporter 'import';

our @EXPORT = qw(floor);
our @EXPORT_OK = @EXPORT;

# shortcut: UUID::Tiny needs only floor for finite numbers. Port core POSIX when PG needs more functions.
sub floor {
    my ($value) = @_;
    my $integer = int($value);
    return $integer > $value ? $integer - 1 : $integer;
}

1;

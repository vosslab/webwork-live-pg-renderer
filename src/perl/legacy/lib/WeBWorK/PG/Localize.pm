# SPDX-License-Identifier: GPL-3.0-or-later
package WeBWorK::PG::Localize;

use strict;
use warnings;
use parent 'Locale::Maketext';

our %Lexicon = (_AUTO => 1);

sub getLoc {
    my ($language) = @_;
    my $handle = __PACKAGE__->get_handle($language);
    return sub {
        my $text = $_[0] // '';
        return $text unless $handle;
        my $translated = eval { $handle->maketext(@_) };
        return $@ ? $text : $translated;
    };
}

1;

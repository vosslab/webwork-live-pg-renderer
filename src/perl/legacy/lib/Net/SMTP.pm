# SPDX-License-Identifier: GPL-3.0-or-later
package Net::SMTP;

use strict;
use warnings;

# PG 2.17 imports SMTP at startup. ASVS 15.2.5: The renderer has no mail transport.
sub new { die "SMTP is unavailable in the local renderer.\n"; }

1;

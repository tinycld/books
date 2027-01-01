// The form hosts of customers and vendors. Core checks the built-in fields and the custom fields of each write, after
// the checks of `parties.ts`, which have texts of their own

import { hooks, log, reject } from 'ferrobase:server'
import { customerHost, vendorHost } from '@tinycld/books/shared/form-hosts'
import { bindFormHost } from '@tinycld/core/server/forms'

bindFormHost({ hooks, reject, log }, customerHost)
bindFormHost({ hooks, reject, log }, vendorHost)

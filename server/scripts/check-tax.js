// Shows whether Stripe Tax will actually collect anything. Run: npm run check-tax
import { stripe } from '../src/stripe.js';
import { config } from '../src/config.js';

const settings = await stripe.tax.settings.retrieve();
const regs = await stripe.tax.registrations.list({ status: 'active', limit: 100 });
const code = await stripe.taxCodes.retrieve(config.taxCode).catch(() => null);
console.log('Tax settings status:', settings.status, settings.status === 'pending' ? `(missing: ${settings.status_details?.pending?.missing_fields?.join(', ')})` : '');
console.log('Head office:', settings.head_office?.address ? `${settings.head_office.address.city}, ${settings.head_office.address.state}` : 'not set');
console.log('Active registrations:', regs.data.length ? regs.data.map((r) => r.country + (r.country_options?.us?.state ? '-' + r.country_options.us.state : '')).join(', ') : 'NONE');
console.log('Product tax code:', config.taxCode, code ? `(${code.name})` : '(not found!)');
if (settings.status !== 'active') console.log('\n=> Stripe Tax is NOT collecting tax. Set the head office in Dashboard > Tax > Settings.');
else if (!regs.data.length) console.log('\n=> Stripe Tax is set up but collects NOTHING until you add a registration (Dashboard > Tax > Registrations) for each state your tax advisor says you must collect in.');
else console.log('\n=> Collecting tax in the states listed above.');

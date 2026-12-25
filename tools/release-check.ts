// Fails while something is missing that the published page needs
import { CONTACT } from '../src/core/contact.ts';

if (!CONTACT.name.trim() || !CONTACT.contact.trim()) {
    console.error('src/core/contact.ts: name and contact for the privacy page are missing');
    process.exitCode = 1;
}

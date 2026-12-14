import { startGuest } from '../kernel/guest-entry';

startGuest(import('./guest').then(m => m.pyodideGuestMain));

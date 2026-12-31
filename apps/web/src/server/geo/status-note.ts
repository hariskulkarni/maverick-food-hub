/** One line for the health pages about our own map services. Settings only: it does not call them. */
import { ownPhotonUrl } from './autocomplete';

export const mapServicesNote = () =>
  `${process.env.VALHALLA_URL ? 'Road routes on' : 'No road engine: routes and times are estimates'} · ${ownPhotonUrl() ? 'own place search on' : 'public place search, no suggestions while typing'}`;

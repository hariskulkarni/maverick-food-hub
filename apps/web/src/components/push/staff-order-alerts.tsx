import { PushToggle } from './push-toggle';

/** Order-alert switch for restaurant staff (admin dashboard and kitchen screen). */
export function StaffOrderAlerts() {
  return (
    <PushToggle
      title="Order alerts on this device"
      description="Get a notification for every new order, and again while an order is not accepted, even when this page is closed."
      unsupportedNote="This browser cannot show order alerts. Use Chrome or Edge. On an iPhone or iPad, add this site to the Home Screen and open it from there."
    />
  );
}

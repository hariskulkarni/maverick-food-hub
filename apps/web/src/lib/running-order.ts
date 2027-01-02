/** GET /api/customer/running-order. */
export interface RunningOrder {
  id: string;
  status: string;
  fulfillmentType: string;
  restaurantName: string;
  /** The rider has the food and will ask for the delivery code. */
  needsCode: boolean;
  /** There are other running orders. */
  more: boolean;
}

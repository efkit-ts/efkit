export interface OrderCreated {
  'id': string;
}

export interface OrderCancelled {
  'reason': string;
}

export interface Channels {
  "orders.cancelled": OrderCancelled;
  "orders.created": OrderCreated;
}

/** Order activity that admins can be emailed about. Shared by the server and the admin panel. */
export const NOTIFICATION_EVENTS = [
 { key: "newOrders", label: "New orders", help: "A member submits an order." },
 { key: "orderEdited", label: "Order edited", help: "A member changes their order." },
 { key: "orderCancelled", label: "Order cancelled or restored", help: "A member cancels their order, or restores a cancelled one." },
] as const;
export type NotificationEvent = typeof NOTIFICATION_EVENTS[number]["key"];
export type NotificationRecipientView = { email: string } & Record<NotificationEvent, boolean>;
export type NotificationSettingsView = { recipients: NotificationRecipientView[]; emailConfigured: boolean };
export const MAX_NOTIFICATION_RECIPIENTS = 20;

# Admin order notification emails

Admins choose who is emailed about order activity on the admin panel's **Notifications** tab. Each address has its own checkboxes:

| Checkbox | Sends an email when |
| --- | --- |
| New orders | A member submits an order. On for new rows. |
| Order edited | A member edits their order in the shop. The email shows the order as it is now. |
| Order cancelled or restored | A member cancels their order, or restores a cancelled one, in the shop. |

Changes made in the admin panel (edits, status changes, cancel, restore, delete) never send an email.

## Sending

- Each action sends **one** email: To the first checked address in the list, with the other checked addresses on CC. The list order is the order on the Notifications tab.
- The email lists the member, order code, season, items, total owed, the member's note, and a link to `/admin`.
- Up to 20 addresses. Addresses are compared without case, so the same address can't be listed twice.
- Sending uses the same Resend account as [member confirmations](ORDER-CONFIRMATION-EMAILS.md), but needs only `RESEND_API_KEY` and `RESEND_FROM_EMAIL`. `ORDER_CONFIRMATION_EMAILS_ENABLED` controls member confirmations only. When the key or sender is missing, the Notifications tab says so and nothing is sent.

## Failure handling

Delivery is best effort, after the order is saved, with a three-second timeout, exactly like member confirmations. A failure logs only `Order notification email failed; the order remains saved.` without recipients or bodies. A checkout retry that replays a saved order sends nothing again, and each email carries a Resend idempotency key of `order-notification/<action>/<order id>/<order version>`. On checkout, the member confirmation and the admin notification are sent at the same time, so checkout waits at most once.

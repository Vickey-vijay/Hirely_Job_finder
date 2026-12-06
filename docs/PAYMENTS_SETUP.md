# Taking money into your bank account (Razorpay)

Checked on razorpay.com/docs on 29 Nov 2026. Re-check on the day you sign up.

## How the money reaches you
Customer pays, Razorpay collects, Razorpay sends it to the bank account you add during sign-up. Normal Indian payments settle in **T+2 working days**, after fees and the GST on those fees. International payments default to T+7. Hirely never holds the money.

## Order of work
1. **Check your job contract** for a rule about side businesses.
2. **Buy the .in domain** and move the site to it. Razorpay reviews your live website, so do this before applying.
3. **Support email** on that domain, for example support@yourdomain.
4. **Site pages Razorpay asks for:** About us, Contact us, Pricing, Terms and conditions, Privacy policy, Refunds policy. Contact needs your real business name, address and email. About us is still to be built.
5. **Sign up** at dashboard.razorpay.com, yourself. Choose **Unregistered** and then **Individual**.
6. **KYC (only you):** personal PAN, the mobile number linked to your CKYC, bank account number and IFSC. If automatic checks fail: Aadhaar or passport, a video of a cancelled cheque, and possibly video KYC (turn off VPN). PAN and address proof must be yours.
7. Upload the sample invoice it asks for, then wait for the review.

## Ask Razorpay support these, in writing, before promising customers anything
1. Are **Subscriptions** and **UPI AutoPay** enabled for an unregistered individual? Their documents do not say.
2. Can an individual accept **international cards**? Their page says individuals use **PayPal** or **international bank transfer** for foreign payments, and other pages are unclear. Until answered, sell in India in rupees only.

## After approval (dashboard)
1. Create two monthly plans: **Basic ₹99** and **Plus ₹199**. Plans cannot be edited later. The ₹499 credit pack is a one-time payment and needs no plan.
2. Turn on **Flash Checkout** (needed for Subscriptions).
3. Add a webhook: `https://YOURDOMAIN/api/webhooks/razorpay`, with a long random secret that you make up. Select the payment, order and subscription events.
4. Start with **Test mode** keys, make a test purchase, then switch to Live keys.

## Put the keys on the server (you type them; do not paste them into chat)
Run each line, then paste the value when asked. It stays hidden.

```bash
bash deploy/set-secret.sh RAZORPAY_KEY_ID
```
```bash
bash deploy/set-secret.sh RAZORPAY_KEY_SECRET
```
```bash
bash deploy/set-secret.sh RAZORPAY_WEBHOOK_SECRET
```
```bash
bash deploy/set-secret.sh RAZORPAY_PLAN_BASIC
```
```bash
bash deploy/set-secret.sh RAZORPAY_PLAN_PLUS
```
The plan settings take the plan IDs (they start with `plan_`).

## First real payment
Pay ₹99 yourself, check that it shows in Razorpay, that your account turns active on the site, and that the money reaches your bank in about two working days. Then cancel the renewal.

## Tax
Razorpay does not decide your GST position. Registration for services is generally required above ₹20 lakh yearly turnover; foreign sales have extra rules. Spend one hour with a chartered accountant before launch. Income from this is taxable even below that limit.

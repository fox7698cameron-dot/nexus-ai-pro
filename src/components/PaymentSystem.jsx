import React from 'react';

// Never capture card details or signal payment success without a real processor.
export default function PaymentSystem() {
  return <section style={{ padding: 24, color: '#fff', fontFamily: 'system-ui' }}>
    <h1>Billing</h1>
    <p role="status">Checkout is not yet available. Payment provider and subscription verification must be configured before accepting payments.</p>
    <p>No card, wallet or gift-card details are collected.</p>
  </section>;
}

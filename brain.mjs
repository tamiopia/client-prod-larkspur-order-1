export function decide(request, ctx = {}) {
  const policy = ctx.policy || {};
  
  const signoff = policy.signoff ?? "Halden Trail Support";
  const approval_limit_cents = policy.approval_limit_cents ?? 25000;
  const holiday_live = policy.holiday_live ?? false;
  const label_fee_cents = policy.label_fee_cents ?? 800;
  const refund_window_days = policy.refund_window_days ?? 30;
  const holiday_refund_window_days = policy.holiday_refund_window_days ?? 45;
  const late_max_days = policy.late_max_days ?? 60;
  const handoff_returns_over = policy.handoff_returns_over ?? 3;
  const repeat_counts_current = policy.repeat_counts_current ?? true;
  const holiday_limit_cents = policy.holiday_limit_cents ?? 15000;
  const holiday_credit_bonus_pct = policy.holiday_credit_bonus_pct ?? 10;
  const holiday_from = policy.holiday_from ?? "11-15";
  const holiday_to = policy.holiday_to ?? "12-31";

  const world_calls = [];
  
  const order = request.order || {};
  const customer = request.customer || {};
  const intent = (request.intent || "").toLowerCase();
  const order_amount_cents = order.amount_cents || 0;
  const order_date = order.date ? new Date(order.date) : null;
  const now = request.now ? new Date(request.now) : new Date();
  
  const returns_count = customer.returns_count || 0;
  const current_return_included = repeat_counts_current ? 1 : 0;
  const effective_returns = returns_count + current_return_included;

  function isHolidaySeason(date) {
    if (!holiday_live) return false;
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const [fromMonth, fromDay] = holiday_from.split("-").map(Number);
    const [toMonth, toDay] = holiday_to.split("-").map(Number);
    const dateVal = month * 100 + day;
    const fromVal = fromMonth * 100 + fromDay;
    const toVal = toMonth * 100 + toDay;
    return dateVal >= fromVal && dateVal <= toVal;
  }

  function daysSinceOrder() {
    if (!order_date) return null;
    const diffMs = now - order_date;
    return Math.floor(diffMs / (1000 * 60 * 60 * 24));
  }

  const days_since = daysSinceOrder();
  const is_holiday = isHolidaySeason(now);
  const effective_refund_window = is_holiday ? holiday_refund_window_days : refund_window_days;
  const effective_limit = is_holiday ? holiday_limit_cents : approval_limit_cents;

  if (intent === "refund" || intent === "return") {
    if (effective_returns > handoff_returns_over) {
      return {
        status: "handoff",
        action: "escalate_to_human",
        amount_cents: 0,
        summary: `Customer has exceeded ${handoff_returns_over} returns. Escalating to human agent. —${signoff}`,
        world_calls
      };
    }

    if (days_since !== null && days_since > late_max_days) {
      return {
        status: "rejected",
        action: "deny_refund",
        amount_cents: 0,
        summary: `Order is beyond the ${late_max_days}-day maximum window for returns. —${signoff}`,
        world_calls
      };
    }

    if (days_since !== null && days_since > effective_refund_window) {
      return {
        status: "rejected",
        action: "deny_refund",
        amount_cents: 0,
        summary: `Order is outside the ${effective_refund_window}-day refund window. —${signoff}`,
        world_calls
      };
    }

    if (order_amount_cents > effective_limit) {
      return {
        status: "handoff",
        action: "escalate_to_human",
        amount_cents: 0,
        summary: `Refund amount of ${order_amount_cents} cents exceeds approval limit of ${effective_limit} cents. Escalating to human agent. —${signoff}`,
        world_calls
      };
    }

    const refund_amount = order_amount_cents;
    return {
      status: "approved",
      action: "refund",
      amount_cents: refund_amount,
      summary: `Refund of ${refund_amount} cents approved. —${signoff}`,
      world_calls
    };
  }

  if (intent === "store_credit" || intent === "credit") {
    if (days_since !== null && days_since > late_max_days) {
      return {
        status: "rejected",
        action: "deny_credit",
        amount_cents: 0,
        summary: `Order is beyond the ${late_max_days}-day maximum window. —${signoff}`,
        world_calls
      };
    }

    let credit_amount = order_amount_cents;
    if (is_holiday) {
      const bonus = Math.floor(order_amount_cents * holiday_credit_bonus_pct / 100);
      credit_amount = order_amount_cents + bonus;
    }

    if (credit_amount > effective_limit) {
      return {
        status: "handoff",
        action: "escalate_to_human",
        amount_cents: 0,
        summary: `Store credit amount of ${credit_amount} cents exceeds approval limit. Escalating to human agent. —${signoff}`,
        world_calls
      };
    }

    return {
      status: "approved",
      action: "store_credit",
      amount_cents: credit_amount,
      summary: `Store credit of ${credit_amount} cents approved. —${signoff}`,
      world_calls
    };
  }

  if (intent === "shipping_label" || intent === "label") {
    return {
      status: "approved",
      action: "provide_label",
      amount_cents: label_fee_cents,
      summary: `Shipping label provided. Label fee: ${label_fee_cents} cents. —${signoff}`,
      world_calls
    };
  }

  if (intent === "order_status" || intent === "status") {
    world_calls.push({ method: "get_order_status", params: { order_id: order.id } });
    return {
      status: "pending",
      action: "lookup_order",
      amount_cents: 0,
      summary: `Looking up order status. —${signoff}`,
      world_calls
    };
  }

  return {
    status: "handoff",
    action: "escalate_to_human",
    amount_cents: 0,
    summary: `Unable to determine intent. Escalating to human agent. —${signoff}`,
    world_calls
  };
}
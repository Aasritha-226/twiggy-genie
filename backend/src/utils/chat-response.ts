export interface EmptyTurnContext {
  assistantText: string;
  hadSearch: boolean;
  everySearchWasEmpty: boolean;
  placeOrderSucceeded?: boolean;
  placedOrderId?: string;
}

export function buildEmptyTurnResponse(context: EmptyTurnContext): string | null {
  if (context.assistantText.trim()) return null;
  if (context.placedOrderId) return `Your simulated order was placed successfully. Order ID: ${context.placedOrderId}.`;
  if (context.placeOrderSucceeded) return "Your simulated order placement completed, but I could not retrieve its order ID. Please check your order tracking.";
  if (context.hadSearch && context.everySearchWasEmpty) {
    return "I couldn't find a dish that matches your active dietary restrictions and price limits. I kept those limits in place. You can ask me to change a limit or search for another dish.";
  }
  return "I couldn't finish this request in one turn. I have not placed an order. Please try a more specific request or ask me to continue.";
}

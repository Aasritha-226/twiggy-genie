export interface EmptyTurnContext {
  assistantText: string;
  hadSearch: boolean;
  everySearchWasEmpty: boolean;
  placeOrderSucceeded?: boolean;
  placedOrderId?: string;
  searchResults?: Array<{ dish_name: string; restaurant_name: string; price: number; eta_minutes: number }>;
  addedDish?: { dish_name: string; restaurant_name: string; price: number };
  preview?: { items: Array<{ dish_name: string; quantity: number }>; total_amount: number };
}

export function buildEmptyTurnResponse(context: EmptyTurnContext): string | null {
  if (context.assistantText.trim()) return null;
  if (context.placedOrderId) return `Your simulated order was placed successfully. Order ID: ${context.placedOrderId}.`;
  if (context.placeOrderSucceeded) return "Your simulated order placement completed, but I could not retrieve its order ID. Please check your order tracking.";
  if (context.preview) {
    const items = context.preview.items.map(item => `${item.quantity} x ${item.dish_name}`).join(", ");
    return `I prepared an order preview for ${items}, total Rs ${context.preview.total_amount}. Please explicitly confirm this preview to place the order. No order has been placed yet.`;
  }
  if (context.addedDish) {
    const dish = context.addedDish;
    return `I added ${dish.dish_name} from ${dish.restaurant_name} to your basket for Rs ${dish.price}. I have not placed an order. Review the basket and approve an order preview when you are ready.`;
  }
  if (context.searchResults?.length) {
    const choices = context.searchResults.slice(0, 3).map(dish => `${dish.dish_name} at ${dish.restaurant_name} - Rs ${dish.price}, about ${dish.eta_minutes} minutes`).join("; ");
    return `I found these options within your active restrictions: ${choices}. I have not added anything to your basket or placed an order. Which option would you like?`;
  }
  if (context.hadSearch && context.everySearchWasEmpty) {
    return "I couldn't find a dish that matches your active dietary restrictions and price limits. I kept those limits in place. You can ask me to change a limit or search for another dish.";
  }
  return "I couldn't finish this request in one turn. I have not placed an order. Please try a more specific request or ask me to continue.";
}

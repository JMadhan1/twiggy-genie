# What goes wrong for diners, and what Twiggy does about it

Desk research done on 22 December 2026. No users were interviewed. Much of the public evidence comes from vendors and consumer reviews, so read it as direction, not measurement.

| Problem | Evidence | What Twiggy does | What it does not do |
|---|---|---|---|
| People do not trust an assistant to buy for them | [Riskified, Sept 2026, 5,100 consumers](https://www.riskified.com/press/agentic-commerce-pulse-consumer-survey-november-2026/): 43% want to approve every purchase, 7% would allow buying without approval. Wrong product is among the top concerns | A server-issued confirmation id, a preview showing items, total, ETA and address, and a second ask above ₹2000 | Cannot prove an outside MCP client really showed the preview |
| AI-placed orders are limited and uneven | [MediaNama, Jan 2026](https://www.medianama.com/2026/01/223-ordering-chatgpt-swiggy-services-working/): testing Swiggy through ChatGPT, some menus failed to load; cash on delivery only | Menus and cart come from one typed tool layer; cancel is a first-class tool | No payments at all |
| Allergies | Structured output alone does not make an ordering agent refuse allergen conflicts ([OrderBench paper](https://arxiv.org/abs/2607.18261), method only; we did not verify its numbers) | Checks in code on add, preview and place; spellings normalised; a kitchen note saved with the order; a plain warning about shared kitchens | Tags come from menu data. Cross-contact cannot be checked |
| Group orders: who owes what | Mostly vendor writing, e.g. [Grab on group orders](https://www.grab.com/inside-grab/stories/grabfood-delivery-group-order/) | Friends join by link, each with their own diet and allergies; per-person totals, copyable to a chat | No payment collection |
| Prices on apps feel higher than expected | [LocalCircles, Jan 2026](https://www.localcircles.com/a/press/page/food-aggregator-survey-jan-2026): 55% of aggregator users say app prices are higher than at the restaurant | The preview total is the whole amount; this demo adds no fees | No real restaurant prices to compare against |
| An assistant retries, or a person forgets, and food arrives twice | Practitioner write-ups on agent retries, e.g. [retries creating two orders](https://dev.to/ross_s/your-ai-agent-retried-a-failed-api-call-and-created-two-orders-3hfl); we found no verified public incident | One confirmation id makes one order; the same items within 30 minutes need a second yes, enforced in code | A deliberate reorder costs one extra reply |
| Small orders add up unnoticed | Weak: small student studies | The preview shows the 30-day total including this order, without advice | No spending limit is enforced |
| Choosing takes effort | Thin evidence ([review](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12736114/)) | "My usual" from past orders, suggestions by time and weather, one clarifying question at most | |

## Considered and left out
- **A ninth MCP tool.** The brief names exactly eight.
- **Payments, refunds, delivery disputes.** Real complaints, but there is no real money or courier here.
- **Invented fees to show a "price breakdown".** The dataset has none.

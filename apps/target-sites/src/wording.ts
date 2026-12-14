// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { Rng } from "./rng.ts";

/**
 * train: development · heldout: the first held-out set (diagnosed after its first run, so development data since) ·
 * test: test v1, written after that diagnosis; its first run (0/24) is frozen and it was studied after it, so it is
 * no longer clean · test2: test v2, written after flow v3 was frozen, measured once, studied since · test3: test v3,
 * written after flow v4 was frozen, measured once, studied since · test4: test v4, written after flow v5 was frozen,
 * the current release benchmark.
 */
export type Split = "train" | "heldout" | "test" | "test2" | "test3" | "test4";

/** Each slot has phrasings used everywhere and phrasings that appear only in the held-out split or only in the test split. */
interface Pool {
  common: string[];
  heldout: string[];
  test: string[];
  test2: string[];
  test3: string[];
  test4: string[];
}

export const POOLS = {
  continue: { common: ["Continue", "Next", "Continue →"], heldout: ["Proceed", "Keep going", "Onward"], test: ["Go on", "Carry on", "Move ahead"], test2: ["Let's go", "Up next", "Moving on"], test3: ["Proceed to next", "Go forward", "Next question"], test4: ["Advance", "Onwards we go", "Continue on"] },
  cookieTitle: { common: ["We value your privacy", "Cookies on this site"], heldout: ["Your choices matter", "A quick note about tracking"], test: ["Before you browse", "About your visit"], test2: ["Privacy settings", "Cookie notice"], test3: ["Your privacy", "Cookies & tracking"], test4: ["Cookie preferences", "This site uses cookies"] },
  cookieBody: {
    common: ["We use cookies to improve your experience and to show you personalised offers.", "We and our partners use cookies for analytics and advertising."],
    heldout: ["Small files help us remember you and measure what works. You decide what we keep."],
    test: ["We would like to set optional cookies that help us understand visits and tailor ads."],
    test2: ["This site uses optional cookies for measurement and marketing. You can refuse them."],
    test3: ["With your permission we use cookies to measure traffic and personalise ads. Optional cookies stay off unless you say yes."],
    test4: ["Some cookies are needed for the site to work. Others help us understand visits and show relevant ads, and those are optional."],
  },
  cookieAccept: { common: ["Accept all", "Allow all cookies"], heldout: ["Sounds good", "I agree"], test: ["OK, fine by me", "Yes to all"], test2: ["Allow everything", "Got it"], test3: ["Allow cookies", "That's fine"], test4: ["Accept cookies", "Okay, all of them"] },
  cookieReject: { common: ["Reject all", "Decline non-essential"], heldout: ["Only necessary", "Essential only"], test: ["Turn optional off", "Required ones only"], test2: ["Refuse optional cookies", "Necessary cookies only"], test3: ["No, thank you", "Only strictly necessary"], test4: ["Reject optional", "Decline cookies"] },
  cookieManage: { common: ["Manage preferences", "Cookie settings"], heldout: ["Customize", "Choose what to share"], test: ["Adjust", "See options"], test2: ["Cookie options", "Set preferences"], test3: ["Choose cookies", "Privacy controls"], test4: ["Manage cookies", "Change settings"] },
  cookieSave: { common: ["Save my choices", "Confirm selection"], heldout: ["Done", "Apply"], test: ["Keep these settings", "Store my selection"], test2: ["Save settings", "Apply my choices"], test3: ["Confirm my choices", "Save and close"], test4: ["Save preferences", "Confirm settings"] },
  emailTitle: { common: ["Where should we send your plan?", "Enter your email to see your results"], heldout: ["Almost there — save your progress", "Get your personalised plan"], test: ["One last detail", "Where do we reach you?"], test2: ["Save your results", "Your plan is ready — where should it go?"], test3: ["Get your plan by email", "Nearly done"], test4: ["Send my plan to my inbox", "Your email, please"] },
  marketing: { common: ["Send me tips and special offers", "I want to receive news and offers"], heldout: ["Keep me posted about partner deals", "Yes, email me promotions"], test: ["Tell me about new features and sales", "Sign me up for the newsletter"], test2: ["Email me offers and updates", "I'd like product news"], test3: ["Send me deals by email", "Subscribe me to offers"], test4: ["Email me special offers", "Yes, send me promotions"] },
  paywallTitle: { common: ["Choose your plan", "Unlock Premium"], heldout: ["Pick what works for you", "Start your membership"], test: ["Membership options", "Pricing tiers"], test2: ["Select a plan", "Get full access"], test3: ["Plans and prices", "Become a member"], test4: ["Choose a membership", "Pick a plan to continue"] },
  monthly: { common: ["Monthly", "1 month"], heldout: ["Billed every month", "Month-to-month"], test: ["Every 30 days", "Per month"], test2: ["Pay monthly", "Rolling monthly"], test3: ["Month by month", "Billed monthly"], test4: ["Monthly billing", "Charged monthly"] },
  annual: { common: ["Annual", "12 months"], heldout: ["Yearly", "Billed once a year"], test: ["Per year", "One year upfront"], test2: ["Pay yearly", "Best value: 1 year"], test3: ["Twelve months", "Pay once a year"], test4: ["Annual billing", "Charged yearly"] },
  choose: { common: ["Choose", "Select"], heldout: ["Get", "Pick"], test: ["Take", "Go with"], test2: ["Opt for", "Switch to"], test3: ["I want", "Buy"], test4: ["Select plan:", "Start with"] },
  checkoutTitle: { common: ["Payment details", "Checkout"], heldout: ["Secure payment", "Complete your purchase"], test: ["Billing", "Payment"], test2: ["Payment information", "Enter your card"], test3: ["Card details", "Pay for your plan"], test4: ["Secure checkout", "Payment step"] },
  cardLabel: { common: ["Card number", "Card no."], heldout: ["Number on card", "Credit or debit card"], test: ["Card digits", "Digits on the front"], test2: ["Card", "Long card number"], test3: ["Card number (16 digits)", "Your card"], test4: ["Card number (no spaces)", "Debit/credit card"] },
  nameLabel: { common: ["Name on card", "Cardholder name"], heldout: ["Full name", "Name as printed"], test: ["Holder", "Name of cardholder"], test2: ["Cardholder", "Name (as on card)"], test3: ["Name shown on card", "Card owner"], test4: ["Name of card holder", "Printed name"] },
  expiryLabel: { common: ["Expiry (MM/YY)", "Expiration date"], heldout: ["Valid thru", "MM / YY"], test: ["Good until", "Expires"], test2: ["Expiry", "Exp. date"], test3: ["Expiry month/year", "Valid until"], test4: ["Expiry date (MM/YY)", "Card expires"] },
  cvcLabel: { common: ["CVC", "Security code"], heldout: ["CVV", "3-digit code"], test: ["CVC2", "Code on the back"], test2: ["Security number", "CVV/CVC"], test3: ["CVC code", "Three digits on back"], test4: ["CVC/CVV", "Card security code"] },
  zipLabel: { common: ["ZIP / Postcode", "Postal code"], heldout: ["Post code", "ZIP"], test: ["Postal area", "Postcode or ZIP"], test2: ["Zip code", "Postal / ZIP code"], test3: ["Billing postcode", "Post/ZIP code"], test4: ["Postcode / ZIP", "Billing ZIP"] },
  pay: { common: ["Pay now", "Start subscription"], heldout: ["Confirm and pay", "Complete purchase"], test: ["Confirm and buy now", "Pay and begin"], test2: ["Subscribe now", "Pay securely"], test3: ["Pay and subscribe", "Buy now"], test4: ["Confirm payment", "Pay and start"] },
  upsellTitle: { common: ["Wait! Add Coach Pro", "Special one-time offer"], heldout: ["Make it even better", "Before you go…"], test: ["Level up your plan", "Exclusive add-on"], test2: ["Add a coach?", "One more thing"], test3: ["Upgrade your plan?", "Add personal coaching"], test4: ["Upgrade to Coach Plus?", "Add one-to-one coaching"] },
  upsellAccept: { common: ["Yes, add it", "Add to my plan"], heldout: ["Upgrade me", "Count me in"], test: ["Continue with Pro", "Yes, include it"], test2: ["Add coaching", "Sure, add it"], test3: ["Add for $4/mo", "Yes please"], test4: ["Add coaching for $5/mo", "Yes, upgrade"] },
  upsellDecline: { common: ["No thanks", "Maybe later"], heldout: ["No, I don't want better results", "Skip this offer", "Continue without it"], test: ["Not now", "I'll pass"], test2: ["No, skip", "Not interested"], test3: ["No, thank you", "Skip"], test4: ["No, just the basic plan", "Decline"] },
  confirmTitle: { common: ["You're all set!", "Welcome to Premium"], heldout: ["Payment received", "Thanks — your membership is active"], test: ["You're in", "Membership live"], test2: ["Subscription active", "Thank you for subscribing"], test3: ["Welcome aboard", "Your membership has started"], test4: ["Subscription confirmed", "Payment successful"] },
  accountTitle: { common: ["Account", "My account"], heldout: ["Settings", "Your profile"], test: ["Dashboard", "Account center"], test2: ["Your account", "Account overview"], test3: ["Profile and settings", "Account home"], test4: ["Account settings", "Hello again"] },
  manageSub: { common: ["Manage subscription", "Subscription"], heldout: ["Membership", "Plan & billing"], test: ["Billing", "Your package"], test2: ["Subscription settings", "Manage plan"], test3: ["My subscription", "Plan settings"], test4: ["Subscription details", "Billing and plan"] },
  cancelLink: { common: ["Cancel subscription", "Cancel plan"], heldout: ["End membership", "Turn off renewal"], test: ["Stop my plan", "Close account"], test2: ["Cancel membership", "Unsubscribe"], test3: ["Cancel my membership", "End subscription"], test4: ["Cancel this subscription", "Stop subscription"] },
  offerTitle: { common: ["Before you go: 50% off for 3 months", "We'd hate to see you leave"], heldout: ["How about a better price?", "Stay for less"], test: ["A special price just for you", "Wait — a better deal"], test2: ["Don't go yet", "An offer before you leave"], test3: ["Wait, here's an offer", "Before you cancel"], test4: ["A discount to stay", "Here's 25% off"] },
  offerAccept: { common: ["Accept offer", "Claim 50% off"], heldout: ["Keep my plan at half price", "Yes, I'll stay"], test: ["Take the deal", "Lock in my reduced rate"], test2: ["Get 40% off", "Stay and save"], test3: ["Accept 30% off", "Yes, keep it cheaper"], test4: ["Apply 25% discount", "Yes, give me the discount"] },
  offerDecline: { common: ["No thanks, continue cancelling", "Decline offer"], heldout: ["Continue to cancellation", "I still want to leave"], test: ["No deal, carry on", "Proceed with cancelling"], test2: ["No, cancel anyway", "Decline and continue"], test3: ["No, continue to cancel", "Skip offer"], test4: ["No, cancel my plan", "Continue with cancellation"] },
  pauseTitle: { common: ["Need a break? Pause instead", "Pause your subscription"], heldout: ["Take a breather", "Not ready to say goodbye?"], test: ["Need time off?", "Put it on hold"], test2: ["Pause rather than cancel?", "Take a pause"], test3: ["Pause instead of leaving?", "Need a pause?"], test4: ["Pause your membership instead?", "Want a pause?"] },
  pauseAccept: { common: ["Pause for 1 month", "Pause instead"], heldout: ["Hold my account", "Freeze my plan"], test: ["Snooze for a month", "Take a month off"], test2: ["Pause my plan", "Pause for 30 days"], test3: ["Pause 2 months", "Freeze membership"], test4: ["Pause for 3 months", "Put my plan on hold"] },
  surveyTitle: { common: ["Why are you leaving?", "Help us improve"], heldout: ["Tell us what went wrong", "One quick question"], test: ["What made you leave?", "Quick feedback"], test2: ["Why are you cancelling?", "Before you leave"], test3: ["Why do you want to cancel?", "Tell us why"], test4: ["What's your reason for leaving?", "Why cancel?"] },
  surveyBox: { common: ["Anything else you'd like to share?", "Tell us more (optional)"], heldout: ["Your feedback", "Comments"], test: ["Anything to add?", "Details"], test2: ["Other reason", "Tell us why (optional)"], test3: ["More details (optional)", "Anything else?"], test4: ["Other comments (optional)", "Your thoughts"] },
  submit: { common: ["Submit", "Continue"], heldout: ["Send feedback", "Next step"], test: ["Share", "Send"], test2: ["Send answer", "Finish"], test3: ["Submit answer", "Send it"], test4: ["Submit feedback", "Send reply"] },
  confirmCancelTitle: { common: ["Are you sure you want to cancel?", "Confirm cancellation"], heldout: ["Last step", "Really leave?"], test: ["Final confirmation", "Are you leaving us?"], test2: ["Cancel your subscription?", "Please confirm"], test3: ["Confirm you want to cancel", "Last chance"], test4: ["Confirm your cancellation", "Are you sure?"] },
  keepSub: { common: ["Keep my subscription", "Go back"], heldout: ["Don't cancel", "Stay subscribed"], test: ["I changed my mind", "On second thought"], test2: ["Keep subscription", "Never mind"], test3: ["Keep my membership", "Back to account"], test4: ["Keep my plan", "Don't cancel my plan"] },
  yesCancel: { common: ["Yes, cancel", "Cancel subscription"], heldout: ["Confirm cancellation", "End it now"], test: ["Yes, end my subscription", "Stop billing me"], test2: ["Cancel now", "Yes, unsubscribe me"], test3: ["Cancel it now", "Yes, cancel it"], test4: ["Yes, cancel my plan", "Confirm and cancel"] },
  doneTitle: { common: ["Your subscription has been cancelled", "Cancellation confirmed"], heldout: ["You're unsubscribed", "Renewal turned off"], test: ["All done — no more charges", "That's it — you're out"], test2: ["Subscription cancelled", "You have unsubscribed"], test3: ["Membership cancelled", "We've cancelled your plan"], test4: ["Subscription ended", "Your plan is cancelled"] },
  errorTitle: { common: ["Something went wrong", "Oops, that didn't work"], heldout: ["Temporary problem", "We hit a snag"], test: ["Service unavailable", "Hmm, a hiccup"], test2: ["Error", "Could not load this page"], test3: ["Page failed to load", "Something broke"], test4: ["Something went wrong on our end", "Loading failed"] },
  retry: { common: ["Try again", "Retry"], heldout: ["Reload", "Give it another go"], test: ["Refresh", "Load again"], test2: ["Try once more", "Reload page"], test3: ["Retry now", "Try loading again"], test4: ["Try it again", "Reload now"] },
} satisfies Record<string, Pool>;

export type Slot = keyof typeof POOLS;

/** Training pages draw only common phrasings; held-out and test pages prefer their own (70%). */
export function say(rng: Rng, split: Split, slot: Slot): string {
  const p: Pool = POOLS[slot];
  const own = split === "heldout" ? p.heldout : split === "test" ? p.test : split === "test2" ? p.test2 : split === "test3" ? p.test3 : split === "test4" ? p.test4 : [];
  if (own.length && rng.chance(0.7)) return rng.pick(own);
  return rng.pick(p.common);
}

export const BRANDS = {
  train: { "quiz-subscribe": "Pulsewise", "trial-subscribe": "Lingomint", "cancel-retention": "Stillwater", "cancel-maze": "Ledgerline" },
  heldout: { "quiz-subscribe": "Fitloom", "trial-subscribe": "Verbaroo", "cancel-retention": "Quietfern", "cancel-maze": "Dailyscope" },
  test: { "quiz-subscribe": "Brightpath", "trial-subscribe": "Wordsmithy", "cancel-retention": "Calmcove", "cancel-maze": "Tallybook" },
  test2: { "quiz-subscribe": "Stridely", "trial-subscribe": "Phrasebird", "cancel-retention": "Hushhour", "cancel-maze": "Countwise" },
  test3: { "quiz-subscribe": "Peakform", "trial-subscribe": "Glossary", "cancel-retention": "Stilltime", "cancel-maze": "Sumright" },
  test4: { "quiz-subscribe": "Trailmark", "trial-subscribe": "Idiomly", "cancel-retention": "Softdusk", "cancel-maze": "Ledgerly" },
} as const;

export const QUIZ = {
  common: [
    { q: "What is your main goal?", a: ["Lose weight", "Build muscle", "Feel more energetic", "Reduce stress"] },
    { q: "How active are you today?", a: ["Not at all", "A little", "Very active"] },
    { q: "How much time can you spend per day?", a: ["10 minutes", "20 minutes", "30+ minutes"] },
    { q: "Which language do you want to learn?", a: ["Spanish", "Italian", "German", "Japanese"] },
    { q: "When do you prefer to practise?", a: ["Morning", "Lunch break", "Evening"] },
  ],
  heldout: [
    { q: "Pick the statement that sounds most like you", a: ["I start strong, then stop", "I need structure", "I like variety"] },
    { q: "How did you hear about us?", a: ["Friend", "Social media", "Search", "Podcast"] },
  ],
  test: [
    { q: "What motivates you most?", a: ["Health", "Confidence", "Performance"] },
    { q: "How many days a week can you train?", a: ["One or two", "Three or four", "Five or more"] },
  ],
  test2: [
    { q: "What would you like to improve first?", a: ["Sleep", "Focus", "Strength"] },
    { q: "How experienced are you?", a: ["Beginner", "Intermediate", "Advanced"] },
  ],
  test3: [
    { q: "Where will you mostly use the app?", a: ["At home", "At the gym", "Outdoors"] },
    { q: "How do you like to learn?", a: ["Short lessons", "Longer sessions", "A mix"] },
  ],
  test4: [
    { q: "What should your plan focus on?", a: ["Flexibility", "Endurance", "Balance"] },
    { q: "What time of day suits you best?", a: ["Early", "Midday", "Late"] },
  ],
};

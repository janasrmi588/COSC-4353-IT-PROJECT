const RULES = [
  {
    id: "password",
    title: "Account access",
    pattern: /\b(password|locked out|sign in|log in|login)\b/i,
    reason: "Your issue mentions a password or account access.",
    steps: [
      "Check that Caps Lock is off and your username is correct.",
      "Use the password-reset option on your university's official sign-in page.",
      "If your account is locked or recovery fails, continue submitting a ticket.",
    ],
  },
  {
    id: "network",
    title: "Wi-Fi or network connection",
    pattern: /\b(wi[\s-]?fi|internet|network|vpn)\b/i,
    reason: "Your issue mentions Wi-Fi, networking, or a VPN.",
    steps: [
      "Check that Wi-Fi is enabled and airplane mode is off.",
      "Disconnect and reconnect to the intended network.",
      "Check whether another website loads to see if the problem affects one website or the whole connection.",
      "If the connection still fails, continue submitting a ticket.",
    ],
  },
  {
    id: "software",
    title: "Software problem",
    pattern: /\b(software|install|installation|application|app|crash|crashes|crashing)\b/i,
    reason: "Your issue mentions software, installation, or an application crash.",
    steps: [
      "Save your work, then close and reopen the affected application.",
      "Check the exact error message and include it in your ticket.",
      "For university software, use the official university download source.",
      "If installation requires administrator access, continue submitting a ticket.",
    ],
  },
  {
    id: "printer",
    title: "Printing problem",
    pattern: /\b(printer|printing|print)\b/i,
    reason: "Your issue mentions printing.",
    steps: [
      "Check that the printer is powered on and has paper.",
      "Confirm that you selected the correct printer.",
      "Check the printer screen for an error message.",
      "If the issue remains, include the printer location and error in your ticket.",
    ],
  },
];

export function getTroubleshooting(body) {
  const title = body?.title;
  const description = body?.description;

  if (
    typeof title !== "string" ||
    typeof description !== "string"
  ) {
    return {
      success: false,
      status: 400,
      message: "Title and description must be text.",
    };
  }

  if (title.length > 150 || description.length > 2000) {
    return {
      success: false,
      status: 400,
      message:
        "Title must be 150 characters or fewer and description 2000 characters or fewer.",
    };
  }

  const text = `${title} ${description}`.trim();

  if (!text) {
    return {
      success: false,
      status: 400,
      message: "Describe your issue before checking for suggestions.",
    };
  }

  const suggestions = RULES
    .filter((rule) => rule.pattern.test(text))
    .slice(0, 2)
    .map(({ id, title, reason, steps }) => ({
      id,
      title,
      reason,
      steps,
    }));

  return {
    success: true,
    status: 200,
    suggestions,
    message: suggestions.length
      ? "Try these steps before joining the queue."
      : "No specific troubleshooting steps matched. You can continue submitting your ticket.",
  };
}
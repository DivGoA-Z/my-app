// src/lib/emailErrors.ts
//
// Supabase's email limits (once a minute per address; a few an hour on
// its free built-in sender) in words a person can act on.

export function friendlyEmailError(message: string): string {
  if (/rate limit/i.test(message)) return 'Too many emails have been sent in the last hour. Please try again in an hour.';
  const wait = message.match(/after (\d+) seconds?/i);
  if (wait) return `Please wait ${wait[1]} seconds before asking again.`;
  return message;
}


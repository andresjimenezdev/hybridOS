/** Only an invitation may follow a login: anything else could send people to another site. */
export function invitePath(value: unknown) {
  const token = String(value ?? "");
  return /^[0-9a-f]{32}$/.test(token) ? `/invitacion/${token}` : null;
}

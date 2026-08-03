"use server";

/**
 * Server action: verify admin password against the ADMIN_PASSWORD env var.
 * Returns true if the password matches, false otherwise.
 * The password is never sent to the browser.
 */
export async function verifyAdminPassword(password: string): Promise<boolean> {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return false;
  return password === expected;
}

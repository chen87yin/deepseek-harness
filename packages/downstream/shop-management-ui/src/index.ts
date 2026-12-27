/** Browser-only Settings package; the Host half is inert. */

/** Required services for the Host half. */
export const inject = [] as const

/**
 * Host placeholder with no registrations.
 * @returns nothing.
 */
export async function apply(): Promise<void> {}

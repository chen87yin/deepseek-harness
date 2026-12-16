/** Host-only credential storage for one active login operation. */

import type { BridgeLoginProfile } from './protocol.ts'

/** Copies login profiles into an operation-owned map that can be cleared as a unit. */
export class LoginCredentials {
  private readonly profiles: Map<string, BridgeLoginProfile>

  /** @param profiles - validated platform credentials supplied by the local caller. */
  constructor(profiles: readonly BridgeLoginProfile[]) {
    this.profiles = new Map(profiles.map(profile => [profile.platform, { ...profile }]))
  }

  /**
   * Read one platform's credentials for a host-side browser fill.
   * @param platform - platform key from the login request.
   * @returns the credential record until {@link clear} is called.
   */
  get(platform: string): BridgeLoginProfile | undefined {
    return this.profiles.get(platform)
  }

  /** Drop every credential reference held for this login operation. */
  clear(): void {
    this.profiles.clear()
  }
}

/**
 * External Bidding platform admin UI (live auction desk in TMS sidebar).
 * Hidden by default.
 *
 * Must be baked at `next build` for the client sidebar:
 *   NEXT_PUBLIC_BIDDING_ADMIN_UI_ENABLED=true
 * (Docker: set in Dockerfile / build arg — runtime env alone is not enough.)
 */
export function isBiddingAdminUiEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_BIDDING_ADMIN_UI_ENABLED === "true") {
    return true;
  }
  if (process.env.NEXT_PUBLIC_BIDDING_ADMIN_UI_ENABLED === "false") {
    return false;
  }
  // Local dev: desk + sidebar on by default; production stays opt-in.
  return process.env.NODE_ENV === "development";
}

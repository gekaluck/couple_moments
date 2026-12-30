import { createHmac, timingSafeEqual } from "node:crypto";

// A capability for one operation on one membership. Leaving and rejoining
// creates a different membership, so an old email cannot mute the new one.
export function unsubscribeToken(membershipId: string, secret: string) {
  const mac = createHmac("sha256", secret).update("duet:unsubscribe:v1:" + membershipId).digest("base64url");
  return membershipId + "." + mac;
}

export function verifyUnsubscribe(token: string | null, secret: string | null) {
  if (!secret || !token || !/^[\w-]{1,128}\.[\w-]{43}$/.test(token)) return null;
  const id = token.split(".")[0];
  return timingSafeEqual(Buffer.from(unsubscribeToken(id, secret)), Buffer.from(token)) ? id : null;
}

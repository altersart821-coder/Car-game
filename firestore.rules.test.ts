/**
 * Dirty Dozen security assertion suite validating the structural invariants
 * mirrored by firestore.rules and security_spec.md.
 */

export interface DirtyDozenCase {
  name: string;
  collection:
    | 'users'
    | 'showrooms'
    | 'transactions'
    | 'messages'
    | 'plotClaims'
    | 'marketplaceListings'
    | 'friendRequests'
    | 'friendships'
    | 'voiceSessions'
    | 'voiceSignals';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    name: '1. Unauthenticated read on /users/{uid}',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: { auth: null, targetUid: 'userA' },
  },
  {
    name: '2. Unverified non-password write on /showrooms/{uid} and /lobbies/{lobbyId}/messages',
    collection: 'messages',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      auth: { uid: 'userA', token: { email_verified: false, firebase: { sign_in_provider: 'anonymous' } } },
      lobbyId: 'city-alpha',
      text: 'Hi',
    },
  },
  {
    name: '3. Cross-user PII read on /users/{userA} by userB',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userB' }, targetUid: 'userA' },
  },
  {
    name: '4. List scraping on /users',
    collection: 'users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userA' } },
  },
  {
    name: '5. Identity spoofing ownerUid/uid != request.auth.uid in /lobbies/{lobbyId}/messages',
    collection: 'messages',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userA' }, uid: 'userB', lobbyId: 'city-alpha', text: 'Spoofed' },
  },
  {
    name: '6. Oversized document ID poisoning (>128 chars)',
    collection: 'transactions',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userA' }, transactionId: 'a'.repeat(1500) },
  },
  {
    name: '7. Ghost field injection (isAdmin: true)',
    collection: 'showrooms',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { ownerUid: 'userA', isAdmin: true },
  },
  {
    name: '8. Oversized string DoW (chat text > 200 chars)',
    collection: 'messages',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userA' }, uid: 'userA', text: 'X'.repeat(500) },
  },
  {
    name: '9. Array exhaustion (garage/unlockedCars > 100 items or invalid element type)',
    collection: 'showrooms',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { placedCars: ['not-a-map'], unlockedCars: Array.from({ length: 120 }, () => 'car') },
  },
  {
    name: '10. Timestamp forgery (createdAt != request.time on transaction)',
    collection: 'transactions',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userA' }, uid: 'userA', createdAt: '1999-01-01T00:00:00Z' },
  },
  {
    name: '11. Immutable ledger tampering (updating or deleting /transactions or /messages)',
    collection: 'transactions',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userA' }, amount: 999999 },
  },
  {
    name: '12. Cross-user showroom & transaction vandalism by userB',
    collection: 'transactions',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userB' }, targetUid: 'userA', transactionId: 'tx-1' },
  },
  {
    name: '13. Self-accepting own friend request or forcing friendship without accepted request',
    collection: 'friendships',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userA' }, userA: 'userA', userB: 'userB', status: 'pending' },
  },
  {
    name: '14. Voice signal spoofing or cross-user voiceSession write',
    collection: 'voiceSignals',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { uid: 'userA' }, fromUid: 'userB', toUid: 'userC', kind: 'offer' },
  },
];

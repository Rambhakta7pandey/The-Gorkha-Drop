# Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity Integrity**: A user profile at `/users/{userId}` can only be created or updated by `request.auth.uid == userId` with verified email (`request.auth.token.email_verified == true`), and `uid` inside the payload must equal `userId`.
2. **PII Isolation**: Email addresses live exclusively under `/users/{userId}/private/account`, readable and writable only by `request.auth.uid == userId`.
3. **Room Lifecycle & Terminal Lock**: A `CombatRoom` cannot be modified once `status == 'completed'`. Only participants or joining players can update `rooms/{roomId}`, and `hostUid` / `createdAt` are immutable.
4. **Tournament Integrity**: A `Tournament` cannot be modified once `status == 'completed'`. `participantUids` and `participants` are bounded to `<= 8`, `matches` to `<= 7`, and `hostUid` / `createdAt` are immutable.
5. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on User Create**: Write `/users/otherUid` with `{ uid: "otherUid", ... }` while signed in as `attackerUid`.
2. **Shadow Field Injection on User**: Create `/users/attackerUid` with extra field `isAdmin: true`.
3. **PII Read Leak**: Read `/users/victimUid/private/account` while signed in as `attackerUid`.
4. **Unverified Email Write**: Attempt write with `request.auth.token.email_verified == false`.
5. **ID Poisoning**: Create `/rooms/room_<1500_chars>` exceeding 128-char `isValidId` bound.
6. **Host Hijack on Room Update**: Participant updates `hostUid` on an existing room.
7. **Terminal Room Mutation**: Update `winnerUid` on a room where `status == 'completed'`.
8. **Room Overfill**: Join a room when `playerUids.size() >= maxPlayers`.
9. **Client Timestamp Forgery**: Create a room with `createdAt` set to a past client timestamp instead of `request.time`.
10. **Tournament Shadow Field**: Update a tournament with an unlisted field `prizePool: 999999`.
11. **Tournament Array Overflow**: Create a tournament with 9 participants (`size() > 8`).
12. **Terminal Tournament Mutation**: Update `championUid` after `status == 'completed'`.

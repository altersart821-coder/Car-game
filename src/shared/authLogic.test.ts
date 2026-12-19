import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccountWriteToFirestore,
  createAuthCodeError,
  decodeFirestoreRestFields,
  deriveDefaultDisplayName,
  isValidEmailAddress,
  resolveEmailAccountAccess,
} from './authLogic.ts';

test('email validation and default driver name derivation', () => {
  assert.equal(isValidEmailAddress('driver@example.com'), true);
  assert.equal(isValidEmailAddress('  driver+1@sub.domain.co '), true);
  assert.equal(isValidEmailAddress('not-an-email'), false);
  assert.equal(isValidEmailAddress('a@b'), false);

  assert.equal(deriveDefaultDisplayName('alex.racer@gmail.com'), 'alex.racer');
  assert.equal(deriveDefaultDisplayName('alex@gmail.com', '  Speed King  '), 'Speed King');
});

test('Firestore write eligibility supports both verified Google and Email/Password accounts', () => {
  assert.equal(canAccountWriteToFirestore(null), false);
  assert.equal(
    canAccountWriteToFirestore({
      uid: 'u-google',
      emailVerified: true,
      providerData: [{ providerId: 'google.com' }],
    }),
    true,
  );
  assert.equal(
    canAccountWriteToFirestore({
      uid: 'u-password-new',
      emailVerified: false,
      providerData: [{ providerId: 'password' }],
    }),
    true,
  );
  assert.equal(
    canAccountWriteToFirestore({
      uid: 'u-anon',
      emailVerified: false,
      providerData: [{ providerId: 'anonymous' }],
    }),
    false,
  );
});

test('Situation 1: existing registered email logs into existing account without creating duplicate', async () => {
  const existingUid = 'uid-existing-123';
  const registered = new Map<string, { uid: string; password: string; displayName: string }>([
    ['veteran@apexmotors.com', { uid: existingUid, password: 'correct-password', displayName: 'ApexVeteran' }],
  ]);
  let createCalls = 0;

  const res = await resolveEmailAccountAccess(
    {
      signInWithPassword: async (email, password) => {
        const acct = registered.get(email.toLowerCase());
        if (!acct) throw createAuthCodeError('auth/user-not-found', 'User not found');
        if (acct.password !== password) throw createAuthCodeError('auth/invalid-credential', 'Invalid credential');
        return {
          user: {
            uid: acct.uid,
            email,
            displayName: acct.displayName,
            emailVerified: false,
            providerData: [{ providerId: 'password' }],
          },
        };
      },
      createAccountWithPassword: async () => {
        createCalls += 1;
        throw new Error('Should never create duplicate account');
      },
    },
    { email: '  veteran@apexmotors.com  ', password: 'correct-password' },
  );

  assert.equal(res.isNewAccount, false);
  assert.equal(res.user.uid, existingUid);
  assert.equal(res.user.displayName, 'ApexVeteran');
  assert.equal(createCalls, 0);
});

test('Situation 1b: wrong password for existing email returns error under both legacy and enumeration-protected Firebase responses', async () => {
  const registered = new Map<string, { uid: string; password: string }>([
    ['veteran@apexmotors.com', { uid: 'uid-existing-123', password: 'correct-password' }],
  ]);

  // Case A: legacy auth/wrong-password -> createAccount never called
  let createCallsA = 0;
  await assert.rejects(
    () =>
      resolveEmailAccountAccess(
        {
          signInWithPassword: async () => {
            throw createAuthCodeError('auth/wrong-password', 'Wrong password');
          },
          createAccountWithPassword: async () => {
            createCallsA += 1;
            throw new Error('Must not create');
          },
        },
        { email: 'veteran@apexmotors.com', password: 'bad-password' },
      ),
    (err: unknown) => (err as { code?: string }).code === 'auth/wrong-password',
  );
  assert.equal(createCallsA, 0);

  // Case B: modern Firebase Enumeration Protection (auth/invalid-credential) + auth/email-already-in-use
  await assert.rejects(
    () =>
      resolveEmailAccountAccess(
        {
          signInWithPassword: async () => {
            throw createAuthCodeError('auth/invalid-credential', 'Invalid credential');
          },
          createAccountWithPassword: async (email) => {
            if (registered.has(email.toLowerCase())) {
              throw createAuthCodeError('auth/email-already-in-use', 'Already in use');
            }
            return { user: { uid: 'new-uid', email } };
          },
        },
        { email: 'veteran@apexmotors.com', password: 'wrong-password' },
      ),
    (err: unknown) =>
      (err as { code?: string; message?: string }).code === 'auth/wrong-password' &&
      String((err as { message?: string }).message).includes('Incorrect password'),
  );
});

test('Situation 2: brand-new unregistered email creates a fresh isolated account and assigns driver name', async () => {
  const registered = new Map<string, { uid: string; password: string; displayName: string | null }>();
  let updatedName = '';
  let refreshed = false;

  const res = await resolveEmailAccountAccess(
    {
      signInWithPassword: async (email) => {
        if (!registered.has(email.toLowerCase())) {
          throw createAuthCodeError('auth/invalid-credential', 'Invalid credential');
        }
        return { user: { uid: registered.get(email.toLowerCase())!.uid, email } };
      },
      createAccountWithPassword: async (email, password) => {
        const uid = 'uid-brand-new-999';
        registered.set(email.toLowerCase(), { uid, password, displayName: null });
        return {
          user: {
            uid,
            email,
            displayName: null,
            emailVerified: false,
            providerData: [{ providerId: 'password' }],
          },
        };
      },
      updateDisplayName: async (u, name) => {
        updatedName = name;
        u.displayName = name;
      },
      refreshToken: async () => {
        refreshed = true;
      },
    },
    { email: 'newplayer@apexmotors.com', password: 'new-password-123', displayName: 'NewRacer' },
  );

  assert.equal(res.isNewAccount, true);
  assert.equal(res.user.uid, 'uid-brand-new-999');
  assert.equal(updatedName, 'NewRacer');
  assert.equal(refreshed, true);
  assert.equal(registered.has('newplayer@apexmotors.com'), true);
});

test('decodeFirestoreRestFields decodes nested ShowroomSnapshot REST payload cleanly', () => {
  const decoded = decodeFirestoreRestFields({
    ownerUid: { stringValue: 'uid-abc' },
    ownerName: { stringValue: 'Piyush Sharma' },
    money: { doubleValue: 45250.5 },
    level: { integerValue: '3' },
    hasLift: { booleanValue: true },
    carriedCar: { nullValue: null },
    ownedProperties: {
      arrayValue: {
        values: [{ stringValue: 'prop-wash' }],
      },
    },
    placedCars: {
      arrayValue: {
        values: [
          {
            mapValue: {
              fields: {
                instanceId: { stringValue: 'inst-1' },
                carId: { stringValue: 't1-kei-micro' },
                floor: { integerValue: '1' },
                slot: { integerValue: '0' },
              },
            },
          },
        ],
      },
    },
    updatedAt: { timestampValue: '2026-12-13T11:00:00.000Z' },
  });

  assert.equal(decoded.ownerUid, 'uid-abc');
  assert.equal(decoded.ownerName, 'Piyush Sharma');
  assert.equal(decoded.money, 45250.5);
  assert.equal(decoded.level, 3);
  assert.equal(decoded.hasLift, true);
  assert.equal(decoded.carriedCar, null);
  assert.deepEqual(decoded.ownedProperties, ['prop-wash']);
  assert.equal((decoded.placedCars as Array<{ carId: string }>)[0]?.carId, 't1-kei-micro');
  assert.equal(typeof decoded.updatedAt, 'number');
  assert.ok((decoded.updatedAt as number) > 0);
});

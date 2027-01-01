import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  isAuthorizedOwnerUser,
  signOutOwner,
  startAutomaticGoogleSignIn,
  syncOwnerProfileRecord,
} from '../firebase';
import { StealthNotFound } from './StealthNotFound';

interface OwnerAuthGateProps {
  children: (owner: { user: User; onSignOut: () => Promise<void> }) => React.ReactNode;
}

export function OwnerAuthGate({ children }: OwnerAuthGateProps) {
  const [authReady, setAuthReady] = useState(false);
  const [ownerUser, setOwnerUser] = useState<User | null>(null);
  const [rejectedNonOwner, setRejectedNonOwner] = useState(false);
  const manualSignOutRef = useRef(false);
  const autoAttemptedRef = useRef(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        setOwnerUser(null);
        setAuthReady(true);
        return;
      }

      if (isAuthorizedOwnerUser(user)) {
        setRejectedNonOwner(false);
        setOwnerUser(user);
        setAuthReady(true);
        void syncOwnerProfileRecord(user).catch((err) => {
          console.error('Owner profile sync warning:', err);
        });
      } else {
        setOwnerUser(null);
        setRejectedNonOwner(true);
        setAuthReady(true);
        void signOutOwner().catch(() => {});
      }
    });

    return () => unsubscribe();
  }, []);

  // Silently attempt automatic Google account detection in the background.
  // No manual sign-in button or auth UI is ever rendered; unauthenticated visitors
  // only see the browser-specific 404 Not Found page.
  useEffect(() => {
    if (
      !authReady ||
      ownerUser ||
      rejectedNonOwner ||
      manualSignOutRef.current ||
      autoAttemptedRef.current
    ) {
      return;
    }

    autoAttemptedRef.current = true;

    const stopAutoSignIn = startAutomaticGoogleSignIn({
      onSuccess: (user) => {
        if (!isAuthorizedOwnerUser(user)) {
          setRejectedNonOwner(true);
          void signOutOwner().catch(() => {});
        }
      },
      onUnavailable: () => {
        // Stay on the artificial 404 page
      },
      onError: () => {
        // Stay on the artificial 404 page
      },
    });

    return () => {
      stopAutoSignIn();
    };
  }, [authReady, ownerUser, rejectedNonOwner]);

  const handleSignOut = async () => {
    manualSignOutRef.current = true;
    setRejectedNonOwner(false);
    await signOutOwner();
  };

  if (!authReady) {
    return <div className="min-h-screen bg-white dark:bg-[#202124]" aria-hidden="true" />;
  }

  if (ownerUser) {
    return <>{children({ user: ownerUser, onSignOut: handleSignOut })}</>;
  }

  return <StealthNotFound />;
}

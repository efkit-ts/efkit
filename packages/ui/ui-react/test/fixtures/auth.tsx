import type { AuthContext } from "@efkit/ui-react/auth";
import { useAuth } from "@efkit/ui-react/auth";

export function AuthProbe({ auth }: { readonly auth: AuthContext }) {
  const { state, refetch, signIn, signOut, renew, handleCallback, accessToken } = useAuth(auth);
  return (
    <div>
      <span className="auth-status">{state.status}</span>
      <span className="auth-user">{state.user?.sub ?? ""}</span>
      <span className="auth-error">{state.error?.code ?? ""}</span>
      <span className="auth-return">{state.returnTo ?? ""}</span>
      <button className="auth-refetch" onClick={() => void refetch().promise()}>
        refetch
      </button>
      <button className="auth-signin" onClick={() => void signIn({ returnTo: "/x" }).promise()}>
        signin
      </button>
      <button className="auth-signout" onClick={() => void signOut({ local: true }).promise()}>
        signout
      </button>
      <button className="auth-renew" onClick={() => void renew().promise()}>
        renew
      </button>
      <button className="auth-callback" onClick={() => void handleCallback("/cb").promise()}>
        callback
      </button>
      <button
        className="auth-token"
        onClick={() => void accessToken({ renewIfExpired: false }).promise()}
      >
        token
      </button>
    </div>
  );
}

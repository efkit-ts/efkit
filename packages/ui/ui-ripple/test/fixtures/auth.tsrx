import type { Environment } from "@efkit/ui-platform-ripple/hydration"
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration"
import { useAuth } from "@efkit/ui-ripple/auth"

export function AuthProbe() @{
	const { state, refetch, signIn, signOut, renew, handleCallback, accessToken } = useAuth()
	<div>
		<span class="auth-status">{state.value.status}</span>
		<span class="auth-user">{state.value.user?.sub ?? ""}</span>
		<span class="auth-error">{state.value.error?.code ?? ""}</span>
		<span class="auth-return">{state.value.returnTo ?? ""}</span>
		<button class="auth-refetch" onclick={() => refetch().promise()}>
			refetch
		</button>
		<button class="auth-signin" onclick={() => signIn({ returnTo: "/x" }).promise()}>
			signin
		</button>
		<button class="auth-signout" onclick={() => signOut({ local: true }).promise()}>
			signout
		</button>
		<button class="auth-renew" onclick={() => renew().promise()}>
			renew
		</button>
		<button class="auth-callback" onclick={() => handleCallback("/cb").promise()}>
			callback
		</button>
		<button class="auth-token" onclick={() => accessToken({ renewIfExpired: false }).promise()}>
			token
		</button>
	</div>
}

export function AuthProbeIn({ environment }: { readonly environment: Environment }) @{
	RippleUiEnvironment.set(environment)
	<AuthProbe />
}

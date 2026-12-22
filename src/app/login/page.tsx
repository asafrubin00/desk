import { signIn } from '@/auth';
import { Mark } from '@/components/Mark';

export default async function Login({ searchParams }: PageProps<'/login'>) {
  const { error } = await searchParams;
  return (
    <main className="flex-1 flex items-center justify-center px-4">
      <div className="w-full max-w-sm text-center">
        <div className="text-accent flex justify-center mb-4">
          <Mark className="w-16 h-16" />
        </div>
        <h1 className="font-serif text-4xl font-medium text-ink">Desk</h1>
        <p className="text-sm text-muted mt-2 mb-8">Private investment desk. Access is limited to invited accounts.</p>
        {error && (
          <p className="text-sm bg-material-bg border border-bad/30 rounded px-3 py-2 mb-4 text-ink">
            {error === 'AccessDenied' ? 'This Google account is not on the access list.' : 'Sign-in failed. Try again.'}
          </p>
        )}
        <form
          action={async () => {
            'use server';
            // After a refusal, Google asks which account to use instead of reusing the refused one.
            await signIn('google', { redirectTo: '/' }, error ? { prompt: 'select_account' } : undefined);
          }}
        >
          <button className="w-full bg-ink text-paper rounded px-4 py-2.5 text-sm font-medium hover:opacity-90">Sign in with Google</button>
        </form>
      </div>
    </main>
  );
}

import { withAuth } from 'next-auth/middleware';

/**
 * Route protection for the dashboard.
 *
 * The middleware only verifies the JWT signature (edge runtime, no database
 * access). The real tenancy check happens in the service layer, where the
 * workspace membership is resolved.
 */
export default withAuth({
  pages: { signIn: '/login' },
});

export const config = {
  matcher: ['/dashboard/:path*'],
};

import { timingSafeEqual } from 'node:crypto';
import { GraphQLError, NoSchemaIntrospectionCustomRule, visit } from 'graphql';
import { createYoga, maskError, type Plugin } from 'graphql-yoga';
import { buildSchema, type RequestHerdr, type StartTiming } from './schema.js';
import type { DiscoveredMachine } from './discovery.js';
import type { Coordinator } from './hermes/coordinator.js';
import type { StartHerdr } from './launch.js';

const MAX_BODY_BYTES = 128 * 1024;
function authenticated(header: string | null, token: string) {
  const candidate = Buffer.from(header ?? '');
  const expected = Buffer.from(`Bearer ${token}`);
  return (
    candidate.length === expected.length && timingSafeEqual(candidate, expected)
  );
}
const jsonError = (status: number, message: string) =>
  Response.json({ errors: [{ message }] }, { status });
/**
 * Where an unexpected error happened: the field, the error's class and the
 * code location. Never its message, which may hold terminal text or prompts.
 */
export function describeUnexpected(error: unknown) {
  const original =
    error instanceof GraphQLError ? (error.originalError ?? error) : error;
  const path =
    error instanceof GraphQLError && error.path
      ? error.path.join('.')
      : 'request';
  const name = original instanceof Error ? original.name : typeof original;
  // The stack starts with "name: message", which may span lines: only what
  // follows it is code locations.
  const header = original instanceof Error ? String(original) : '';
  const frame =
    original instanceof Error && original.stack?.startsWith(header)
      ? original.stack
          .slice(header.length)
          .split('\n')
          .map((line) => line.trim())
          .find((line) => line.startsWith('at '))
          ?.slice(3)
      : undefined;
  return `Bridge error in ${path}: ${name}${frame ? ` at ${frame}` : ''}`;
}

export function createBridge(options: {
  token: string;
  request: RequestHerdr;
  discover?: () => Promise<DiscoveredMachine[]>;
  startTiming?: StartTiming;
  /** The home folder for home terminals; defaults to the user's home. */
  homeDir?: string;
  /** The Hermes coordinator; without one, Hermes reports itself as not set up. */
  hermes?: Coordinator;
  /** Starts Herdr when it is not running; without one, startHerdr is refused. */
  startHerdr?: StartHerdr;
  /** Where unexpected errors are reported (see describeUnexpected). */
  log?: (line: string) => void;
}) {
  const log = options.log ?? ((line: string) => console.error(line));
  if (options.token.length < 32)
    throw new Error('Bridge token must contain at least 32 characters.');
  const limits: Plugin = {
    onValidate({ params, setResult, addValidationRule }) {
      if (process.env.NODE_ENV !== 'development')
        addValidationRule(NoSchemaIntrospectionCustomRule);
      let fields = 0;
      let fragments = 0;
      let operations = 0;
      visit(params.documentAST, {
        Field() {
          fields++;
        },
        FragmentSpread() {
          fragments++;
        },
        OperationDefinition() {
          operations++;
        },
      });
      if (fields > 100 || fragments > 20 || operations !== 1)
        setResult([new GraphQLError('Request is too complex.')]);
    },
  };
  const yoga = createYoga({
    schema: buildSchema(
      options.request,
      options.discover,
      options.startTiming,
      options.homeDir,
      options.hermes,
      options.startHerdr,
    ),
    graphqlEndpoint: '/graphql',
    graphiql: false,
    landingPage: false,
    logging: false,
    cors: false,
    batching: false,
    // The app sees "Unexpected error."; the bridge's log says where it was.
    maskedErrors: {
      maskError(error, message, isDev) {
        const masked = maskError(error, message, isDev);
        if (masked !== error) log(describeUnexpected(error));
        return masked;
      },
    },
    plugins: [limits],
  });
  return async (request: Request): Promise<Response> => {
    if (!authenticated(request.headers.get('authorization'), options.token))
      return jsonError(401, 'Invalid pairing token.');
    if (new URL(request.url).pathname !== '/graphql')
      return jsonError(404, 'Use /graphql.');
    if (request.method !== 'POST')
      return jsonError(405, 'Use POST for GraphQL operations.');
    if (!request.headers.get('content-type')?.startsWith('application/json'))
      return jsonError(415, 'Use application/json.');
    if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES)
      return jsonError(413, 'Request is too large.');
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > MAX_BODY_BYTES) {
            await reader.cancel();
            return jsonError(413, 'Request is too large.');
          }
          chunks.push(value);
        }
      } catch {
        return jsonError(400, 'Could not read request.');
      }
    }
    const body = Buffer.concat(chunks).toString('utf8');
    try {
      const parsed: unknown = JSON.parse(body);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        return jsonError(400, 'Send one GraphQL operation.');
    } catch {
      return jsonError(400, 'Invalid JSON.');
    }
    const response = await yoga.fetch(
      new Request(request.url, {
        method: 'POST',
        headers: request.headers,
        body,
      }),
    );
    response.headers.set('cache-control', 'no-store');
    return response;
  };
}

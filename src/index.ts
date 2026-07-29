import {
  RelintioAgent,
  type RelintioConfig,
  type RelintioState,
  type RelintioVerdict,
} from '@relintio/browser-core';
import {
  DestroyRef,
  Injectable,
  InjectionToken,
  type Provider,
  inject,
  signal,
} from '@angular/core';
import type { HttpEvent, HttpHandlerFn, HttpRequest } from '@angular/common/http';
import { type Observable, from, switchMap, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

export type { RelintioConfig, RelintioState, RelintioVerdict };

export const RELINTIO_CONFIG = new InjectionToken<RelintioConfig>('RELINTIO_CONFIG');

class AngularAgent extends RelintioAgent {
  protected agentKind(): string {
    return 'angular';
  }
}

/**
 * The Relintio agent as an Angular service.
 *
 * Every security rule — the publishable-key refusal, the `http`/`https` check
 * on a challenge URL, the three-part `postMessage` validation, the ten-second
 * timeout floor, failing open on every error — lives in
 * `@relintio/browser-core` and is shared with the React, Vue, Svelte and Expo
 * SDKs. Nothing in this file decides anything about security, which is
 * deliberate: five reimplementations is five chances to get the licence-key
 * boundary wrong exactly once.
 */
@Injectable({ providedIn: 'root' })
export class RelintioService {
  private readonly agent: AngularAgent;

  /** Reactive state, as an Angular signal. */
  readonly state = signal<RelintioState>({
    isChallenging: false,
    challengeUrl: null,
    resolvedCount: 0,
    verdict: null,
  });

  readonly usable: boolean;

  constructor() {
    const config = inject(RELINTIO_CONFIG);
    this.agent = new AngularAgent(config);
    this.usable = this.agent.isUsable();

    if (!this.usable) {
      return;
    }

    const stop = this.agent.subscribe((next) => this.state.set(next));

    if (config.verifyOnMount) {
      void this.agent.verify();
    }

    // Angular tears services down with the injector that created them, so the
    // agent's timers and listeners go with it rather than outliving the app.
    inject(DestroyRef).onDestroy(() => {
      stop();
      this.agent.dispose();
    });
  }

  challenge(url: string): Promise<void> {
    return this.usable ? this.agent.challenge(url) : Promise.resolve();
  }

  verify(): Promise<RelintioVerdict | null> {
    return this.usable ? this.agent.verify() : Promise.resolve(null);
  }

  /**
   * Whether a `message` event is the current challenge reporting success.
   *
   * Pass the iframe's `contentWindow`. Origin, source frame and exact message
   * body are all checked; the component decides nothing.
   */
  isChallengeSuccess(event: MessageEvent, frame: Window | null | undefined): boolean {
    return this.agent.isChallengeSuccess(event, frame);
  }

  resolveChallenge(): void {
    this.agent.resolveChallenge();
  }

  /** Attributes the challenge iframe must carry. */
  readonly frameAttrs = {
    // No `allow-top-navigation`: a challenge page must not be able to move the
    // visitor off the site it is protecting.
    sandbox: 'allow-forms allow-scripts allow-same-origin',
    referrerPolicy: 'no-referrer',
    title: 'Security check',
  } as const;
}

/**
 * A functional `HttpInterceptor`.
 *
 * Registers with `provideHttpClient(withInterceptors([relintioInterceptor]))`.
 * When your own API answers 403 with `X-Relintio-Challenge`, the visitor is
 * challenged and the request is retried once — never in a loop, because a
 * second challenge on the retry is an answer, not a reason to ask again.
 */
export function relintioInterceptor(
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
): Observable<HttpEvent<unknown>> {
  const relintio = inject(RelintioService);

  return next(request).pipe(
    catchError((error: unknown) => {
      const response = error as { status?: number; headers?: { get(name: string): string | null } };

      if (response?.status !== 403) {
        return throwError(() => error);
      }

      const challengeUrl = response.headers?.get('X-Relintio-Challenge');
      if (!challengeUrl) {
        return throwError(() => error);
      }

      return from(relintio.challenge(challengeUrl)).pipe(
        switchMap(() => next(request)),
        // Unsolved. Surface the original 403 rather than a synthesised error,
        // so the caller sees exactly what the server said.
        catchError(() => throwError(() => error)),
      );
    }),
  );
}

/**
 * Provide Relintio.
 *
 * ```ts
 * bootstrapApplication(AppComponent, {
 *   providers: [
 *     provideRelintio({ publishableKey: 'pk_live_...' }),
 *     provideHttpClient(withInterceptors([relintioInterceptor])),
 *   ],
 * });
 * ```
 */
export function provideRelintio(config: RelintioConfig): Provider[] {
  return [{ provide: RELINTIO_CONFIG, useValue: config }];
}

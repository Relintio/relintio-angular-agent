# @relintio/angular-agent

Runtime application security for Angular 16+, from
[Relintio](https://relintio.com).

```bash
npm install @relintio/angular-agent
```

```ts
// main.ts
import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRelintio, relintioInterceptor } from '@relintio/angular-agent';

bootstrapApplication(AppComponent, {
  providers: [
    provideRelintio({ publishableKey: 'pk_live_...' }),
    provideHttpClient(withInterceptors([relintioInterceptor])),
  ],
});
```

Get a publishable key from **Dashboard → Deployment → Angular**.

## The key

This runs in your visitors' browsers, so it takes a **publishable** key
(`pk_live_…`) and nothing else. A publishable key is public by design and can do
exactly one thing: ask Relintio for a verdict on a request.

Your **licence key must never appear in frontend code**. It signs challenge
passports and request signatures — anyone holding it can walk through your WAF.
The agent refuses to start if it is given one, and says so in the console.

## Reacting to a challenge

`relintioInterceptor` watches `HttpClient` responses. When your own API answers
`403` with an `X-Relintio-Challenge` header, the visitor is challenged and the
request is retried once — never in a loop.

```ts
@Component({
  selector: 'app-relintio-challenge',
  standalone: true,
  template: `
    @if (relintio.state().isChallenging) {
      <iframe
        #frame
        [src]="relintio.state().challengeUrl"
        [attr.sandbox]="relintio.frameAttrs.sandbox"
        [attr.referrerpolicy]="relintio.frameAttrs.referrerPolicy"
        class="relintio-challenge"
      ></iframe>
    }
  `,
})
export class RelintioChallengeComponent {
  readonly relintio = inject(RelintioService);
  @ViewChild('frame') frame?: ElementRef<HTMLIFrameElement>;

  @HostListener('window:message', ['$event'])
  onMessage(event: MessageEvent) {
    if (this.relintio.isChallengeSuccess(event, this.frame?.nativeElement.contentWindow)) {
      this.relintio.resolveChallenge();
    }
  }
}
```

State is an Angular **signal**, so templates update without a subscription. The
overlay is yours to style.

## Front end only?

If the Angular app is the whole product and there is no server of yours to run an
agent on, ask for a verdict on load:

```ts
provideRelintio({ publishableKey: 'pk_live_...', verifyOnMount: true });
```

Otherwise leave it off. Protection belongs at your origin, and this SDK reacting
to it is the right shape.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `publishableKey` | — | Required. Must begin `pk_`. |
| `apiUrl` | `https://api.relintio.com/v1` | Override for staging or self-hosting. |
| `verifyOnMount` | `false` | Ask for a verdict on load. |
| `challengeTimeoutMs` | `120000` | Floored at 10s. |

## What happens when Relintio is unreachable

Your app keeps working. Every failure path in this agent fails open — a security
agent that blocks a page because it could not reach its control plane has turned
our outage into yours.

## API base

`https://api.relintio.com/v1`

## Licence

MIT.

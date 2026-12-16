import type { ReactNode } from 'react';
import { AboutLink, BrandLogo, Segment } from '@/shared/ui';
import styles from './identity.module.css';

/** Server-renderable building blocks (no client state). */
export function AuthCard(props: { title: string; children: ReactNode }) {
  return (
    <main id="main-content" className={styles.authWrap} tabIndex={-1}>
      <span className={styles.authGlow} aria-hidden="true" />
      <section className={`${styles.card} ${styles.authCard}`} aria-labelledby="auth-title">
        <div className={styles.authBrand}>
          <BrandLogo variant="login" />
          <h1 id="auth-title" className={styles.authTitle}>
            {props.title}
          </h1>
        </div>
        <div className={styles.authBody}>
          {props.children}
          <AboutLink />
        </div>
      </section>
    </main>
  );
}

export function PageSection(props: { title: string; children: ReactNode; id?: string }) {
  return (
    <Segment title={props.title} level={2} aria-label={props.title}>
      {props.children}
    </Segment>
  );
}

/** Status is always conveyed by TEXT (never colour alone). */
export function Badge(props: { children: ReactNode }) {
  return <span className={styles.badge}>{props.children}</span>;
}

export { styles as identityStyles };

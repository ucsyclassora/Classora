import type { ReactNode } from 'react';
import { AboutLink, BrandLogo } from '@/shared/ui';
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
  const id = props.id ?? `s-${props.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id}>{props.title}</h2>
      {props.children}
    </section>
  );
}

/** Status is always conveyed by TEXT (never colour alone). */
export function Badge(props: { children: ReactNode }) {
  return <span className={styles.badge}>{props.children}</span>;
}

export { styles as identityStyles };

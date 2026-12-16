import type { ReactNode } from 'react';
import styles from './classroom.module.css';

export function PageSection(props: { title: string; children: ReactNode; id?: string }) {
  const id = props.id ?? `s-${props.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id}>{props.title}</h2>
      {props.children}
    </section>
  );
}

/** Status is always conveyed by TEXT, never by colour alone. */
export function Badge(props: { children: ReactNode }) {
  return <span className={styles.badge}>{props.children}</span>;
}

export { styles as classroomStyles };

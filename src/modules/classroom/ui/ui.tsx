import type { ReactNode } from 'react';
import { Segment } from '@/shared/ui';
import styles from './classroom.module.css';

export function PageSection(props: { title: string; children: ReactNode }) {
  return (
    <Segment title={props.title} level={2} aria-label={props.title}>
      {props.children}
    </Segment>
  );
}

/** Status is always conveyed by TEXT, never by colour alone. */
export function Badge(props: { children: ReactNode }) {
  return <span className={styles.badge}>{props.children}</span>;
}

export { styles as classroomStyles };

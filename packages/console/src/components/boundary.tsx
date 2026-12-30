import { Component, type ReactNode } from "react";

export interface BoundaryProps {
  /** What is drawn within, by its address or its own words: at another it is drawn anew. */
  readonly of: string;
  /** What stands in its place once it threw. */
  readonly instead: ReactNode;
  readonly children: ReactNode;
}

interface Drawn {
  readonly of: string;
  readonly failed: boolean;
}

/** Around what may throw as it is drawn: with nothing around it, what throws takes the whole window along. */
export class Boundary extends Component<BoundaryProps, Drawn> {
  override readonly state: Drawn = { of: this.props.of, failed: false };

  static getDerivedStateFromError(): Partial<Drawn> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: BoundaryProps, drawn: Drawn): Drawn | null {
    return props.of === drawn.of ? null : { of: props.of, failed: false };
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.instead : this.props.children;
  }
}

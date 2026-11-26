/** Bind independent disclosure state to a Chat seat's reset source. */
import { useCallback, useState, useSyncExternalStore } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { UseDisclosure } from '../contract/slots.ts'

/**
 * Own one initially collapsed disclosure without an external subscription.
 * @param initialExpanded - default until this generation records a reader choice.
 * @param version - reset generation; unchanged generations retain local open state.
 * @returns the open state, an explicit setter, and a toggle action.
 */
export function useDisclosure(initialExpanded = false, version = 0): ReturnType<UseDisclosure> {
  const [choice, setChoice] = useState<{ readonly version: number; readonly expanded: boolean } | null>(null)
  const expanded = choice?.version === version ? choice.expanded : initialExpanded
  const setExpanded = useCallback((open: boolean) => {
    setChoice({ version, expanded: open })
  }, [version])
  const toggle = useCallback(() => {
    setChoice({ version, expanded: !expanded })
  }, [expanded, version])
  return { expanded, setExpanded, toggle }
}

/**
 * Bind a Hook without subscribing until a component calls it.
 * @param reset - stable source whose version advances when the seat is hidden by its Turn.
 * @returns a Hook with independent open state for each invocation.
 */
export function bindDisclosure(reset: ObservableSnapshot<number>): UseDisclosure {
  const subscribe = (listener: () => void) => reset.subscribe(listener)
  const getSnapshot = () => reset.getSnapshot()
  return function useBoundDisclosure(initialExpanded = false) {
    const version = useSyncExternalStore(subscribe, getSnapshot)
    return useDisclosure(initialExpanded, version)
  }
}

import React from 'react';
import { debounce } from 'obsidian';
import { ZoteroConnectorSettings } from '../types';

/**
 * Custom hook for handling toggle settings with unified state management
 * Provides both UI-immediate feedback and debounced persistence
 */
export function useToggleSetting(
  key: keyof ZoteroConnectorSettings,
  updateSetting: (key: keyof ZoteroConnectorSettings, value: any) => void,
  currentValue: boolean
): { isEnabled: boolean; toggle: () => void } {
  const [isEnabled, setIsEnabled] = React.useState(currentValue);

  const toggle = React.useCallback(() => {
    setIsEnabled((prev) => {
      const newValue = !prev;
      updateSetting(key, newValue);
      return newValue;
    });
  }, [key, updateSetting]);

  // Sync local state with global settings when they change externally
  React.useEffect(() => {
    setIsEnabled(currentValue);
  }, [currentValue]);

  return { isEnabled, toggle };
}

/**
 * Custom hook for debounced state updates
 * Provides immediate UI feedback while debouncing the actual save operation
 */
export function useDebouncedState<T>(
  initialValue: T,
  onDebouncedChange: (value: T) => void,
  debounceDelay: number = 300
): {
  value: T;
  setValue: (value: T) => void;
  isDirty: boolean;
} {
  const [value, setValue] = React.useState(initialValue);
  const [isDirty, setIsDirty] = React.useState(false);

  const debouncedUpdate = React.useMemo(
    () =>
      debounce(
        (newValue: T) => {
          onDebouncedChange(newValue);
          setIsDirty(false);
        },
        debounceDelay,
        false
      ),
    [onDebouncedChange, debounceDelay]
  );

  const handleSetValue = React.useCallback(
    (newValue: T) => {
      setValue(newValue);
      setIsDirty(true);
      debouncedUpdate(newValue);
    },
    [debouncedUpdate]
  );

  // Reset to initial value if it changes externally
  React.useEffect(() => {
    setValue(initialValue);
    setIsDirty(false);
  }, [initialValue]);

  return { value, setValue: handleSetValue, isDirty };
}

/**
 * Custom hook for debounced input values
 * Provides immediate UI feedback while the actual update is debounced
 */
export function useDebouncedInput(
  initialValue: string,
  onDebouncedChange: (value: string) => void,
  debounceDelay: number = 500
): {
  value: string;
  setValue: (value: string) => void;
  isDirty: boolean;
} {
  const [value, setValue] = React.useState(initialValue);
  const [isDirty, setIsDirty] = React.useState(false);

  const debouncedUpdate = React.useMemo(
    () =>
      debounce(
        (newValue: string) => {
          onDebouncedChange(newValue);
          setIsDirty(false);
        },
        debounceDelay,
        false
      ),
    [onDebouncedChange, debounceDelay]
  );

  const handleSetValue = React.useCallback(
    (newValue: string) => {
      setValue(newValue);
      setIsDirty(true);
      debouncedUpdate(newValue);
    },
    [debouncedUpdate]
  );

  // Reset to initial value if it changes externally
  React.useEffect(() => {
    setValue(initialValue);
    setIsDirty(false);
  }, [initialValue]);

  return { value, setValue: handleSetValue, isDirty };
}

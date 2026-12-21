import { useState } from 'react';
import { BackHandler, TextInput } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nProvider } from '../i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../storage/locale-storage';
import { LeaveGuardProvider, useEditedSince, useLeaveGuard } from './DiscardConfirm';
import { ScreenHeader } from './ScreenHeader';

/** A screen with a header and one form: what is typed marks the screen as not saved. */
function Screen({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState('');
  useLeaveGuard(name !== '');
  return (
    <>
      <ScreenHeader title="شاشة" onBack={onBack} />
      <TextInput value={name} onChangeText={setName} testID="name" />
    </>
  );
}

async function show(onBack: () => void, back = jest.fn()) {
  await render(
    <I18nProvider storage={new InMemoryLocaleStorage()}>
      <LeaveGuardProvider back={back}>
        <Screen onBack={onBack} />
      </LeaveGuardProvider>
    </I18nProvider>,
  );
}

describe('asking before what was typed is dropped (owner trial 2026-12-21)', () => {
  it('leaves at once when nothing was typed', async () => {
    const onBack = jest.fn();
    await show(onBack);
    await fireEvent.press(screen.getByTestId('screen-back'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('leave')).toBeNull();
  });

  it('asks «حذف التعديلات / إلغاء» before «رجوع» drops what was typed', async () => {
    const onBack = jest.fn();
    await show(onBack);
    await fireEvent.changeText(screen.getByTestId('name'), 'تجربة');
    await fireEvent.press(screen.getByTestId('screen-back'));
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByTestId('leave')).toBeTruthy();
    expect(screen.getByText('حذف التعديلات')).toBeTruthy();

    // «إلغاء»: stays, with what was typed.
    await fireEvent.press(screen.getByTestId('leave-no'));
    expect(screen.queryByTestId('leave')).toBeNull();
    expect(screen.getByTestId('name').props.value).toBe('تجربة');
    expect(onBack).not.toHaveBeenCalled();

    // «حذف التعديلات»: leaves.
    await fireEvent.press(screen.getByTestId('screen-back'));
    await fireEvent.press(screen.getByTestId('leave-yes'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("asks on Android's back button too, and lets it go when nothing was typed", async () => {
    type Handler = Parameters<typeof BackHandler.addEventListener>[1];
    const handlers: Handler[] = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
      handlers.push(handler);
      return { remove: () => undefined };
    });
    const back = jest.fn();
    await show(jest.fn(), back);
    const event = {} as Parameters<Handler>[0];
    const press = () => handlers.map((handler) => handler(event)).some(Boolean);

    expect(press()).toBe(false); // nothing typed: the system goes back itself

    await fireEvent.changeText(screen.getByTestId('name'), 'تجربة');
    let handled = false;
    await act(async () => {
      handled = press();
    });
    expect(handled).toBe(true);
    expect(screen.getByTestId('leave')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('leave-yes'));
    expect(back).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('counts a form that opens and closes in place from the moment it opens', async () => {
    const seen: boolean[] = [];
    function Probe({ value, openedAs }: { value: string; openedAs: string | null }) {
      seen.push(useEditedSince(value, openedAs));
      return null;
    }
    const now = () => seen[seen.length - 1];
    const view = await render(<Probe value="5" openedAs={null} />);
    expect(now()).toBe(false); // closed
    await view.rerender(<Probe value="7" openedAs="line-1" />);
    expect(now()).toBe(false); // opened on 7
    await view.rerender(<Probe value="8" openedAs="line-1" />);
    expect(now()).toBe(true); // 8 typed
    await view.rerender(<Probe value="7" openedAs="line-1" />);
    expect(now()).toBe(false); // back to what it opened with
    await view.rerender(<Probe value="8" openedAs={null} />);
    expect(now()).toBe(false); // closed again
  });
});

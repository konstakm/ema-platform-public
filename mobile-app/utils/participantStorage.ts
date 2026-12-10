import AsyncStorage from '@react-native-async-storage/async-storage';

// Device storage keys for the participant. On web AsyncStorage is
// window.localStorage under the same key names. clearParticipantDevice
// removes every one of these when the participant leaves.
export const PARTICIPANT_ID_KEY = 'participant_id';
export const PARTICIPANT_CODE_KEY = 'participant_code';
export const LAST_SYNCED_TZ_KEY = 'ema_last_synced_tz';

export function getParticipantId(): Promise<string | null> {
  return AsyncStorage.getItem(PARTICIPANT_ID_KEY);
}

export async function readParticipant(): Promise<{ id: string | null; code: string | null }> {
  const [id, code] = await Promise.all([
    AsyncStorage.getItem(PARTICIPANT_ID_KEY),
    AsyncStorage.getItem(PARTICIPANT_CODE_KEY),
  ]);
  return { id, code };
}

export async function saveParticipant(id: string, code: string): Promise<void> {
  await AsyncStorage.multiSet([
    [PARTICIPANT_CODE_KEY, code],
    [PARTICIPANT_ID_KEY, id],
  ]);
}

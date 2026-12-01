import { Platform } from 'react-native';
import { CameraView } from 'expo-camera';
import { scanCancelled } from './pairing';

/**
 * Google's code scanner (Play services) on Android: its own screen, no camera
 * permission for the app, which gets only the decoded text.
 */
export function canScan() {
  return (
    Platform.OS === 'android' && CameraView.isModernBarcodeScannerAvailable
  );
}

/** The text of one QR code; null when the person closes the scanner. */
export function scanCode(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    // On Android the event can arrive just after launchScanner resolves, so
    // the code comes from the event, never from the launch.
    const subscription = CameraView.onModernBarcodeScanned((result) => {
      subscription.remove();
      resolve(result.data);
    });
    CameraView.launchScanner({ barcodeTypes: ['qr'] }).catch(
      (error: unknown) => {
        subscription.remove();
        if (scanCancelled(error)) resolve(null);
        else reject(error instanceof Error ? error : new Error('Scan failed.'));
      },
    );
  });
}

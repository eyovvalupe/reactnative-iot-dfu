import * as base64 from 'base64-js';
import { PermissionsAndroid, Platform } from 'react-native';
import { BleError, BleManager, Characteristic, Device } from 'react-native-ble-plx';

// Create a global instance of BleManager
const bleManager = new BleManager();

// Service and characteristic UUIDs 
// Note: Replace these with your device's actual UUIDs 
const DATA_SERVICE_UUID = '180D'; // Example: Heart Rate Service
const DATA_CHARACTERISTIC_UUID = '2A37'; // Example: Heart Rate Measurement

/**
 * Check if device is a duplicate in the array
 */
const isDuplicateDevice = (devices: Device[], nextDevice: Device) =>
    devices.findIndex((device) => nextDevice.id === device.id) > -1;

/**
 * Request necessary BLE permissions on Android
 */
const requestPermissions = async () => {
    if (Platform.OS === 'android') {
        // For Android 12+ (API level 31+)
        if (Platform.Version >= 31) {
            const bluetoothScanPermission = await PermissionsAndroid.request(
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
                {
                    title: "Bluetooth Scan Permission",
                    message: "App needs Bluetooth scanning permission",
                    buttonPositive: "OK",
                }
            );

            const bluetoothConnectPermission = await PermissionsAndroid.request(
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
                {
                    title: "Bluetooth Connect Permission",
                    message: "App needs Bluetooth connection permission",
                    buttonPositive: "OK",
                }
            );

            const fineLocationPermission = await PermissionsAndroid.request(
                PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
                {
                    title: "Location Permission",
                    message: "Bluetooth scanning requires location permission",
                    buttonPositive: "OK",
                }
            );

            return (
                bluetoothScanPermission === PermissionsAndroid.RESULTS.GRANTED &&
                bluetoothConnectPermission === PermissionsAndroid.RESULTS.GRANTED &&
                fineLocationPermission === PermissionsAndroid.RESULTS.GRANTED
            );
        } else {
            // For Android 11 and below
            const granted = await PermissionsAndroid.request(
                PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
                {
                    title: "Location Permission",
                    message: "Bluetooth scanning requires location permission",
                    buttonPositive: "OK",
                }
            );
            return granted === PermissionsAndroid.RESULTS.GRANTED;
        }
    }

    // iOS doesn't require runtime permission for BLE (handled through Info.plist)
    return true;
};

/**
 * Scan for nearby BLE devices
 * @param deviceNameFilter Optional name to filter devices by
 * @param onDeviceFound Callback for when a device is discovered
 */
const scanForDevices = (
    deviceNameFilter: string | null,
    onDeviceFound: (device: Device) => void,
    onScanComplete?: () => void
) => {
    // Start scanning for all devices
    bleManager.startDeviceScan(null, null, (error, device) => {
        if (error) {
            console.error('BLE scan error:', error);
            return;
        }

        if (device) {
            const deviceName = device.name || device.localName;
            console.log(`Found device: ${deviceName || 'Unknown'} (${device.id})`);

            // Filter by name if provided
            if (!deviceNameFilter ||
                (deviceName && (deviceName.includes(deviceNameFilter) ||
                    deviceName.toLowerCase().includes(deviceNameFilter.toLowerCase())))) {
                onDeviceFound(device);
            }
        }
    });

    // Auto-stop scan after 15 seconds to save battery
    setTimeout(() => {
        stopScan();
        if (onScanComplete) {
            onScanComplete();
        }
    }, 15000);
};

/**
 * Stop the BLE scan
 */
const stopScan = () => {
    bleManager.stopDeviceScan();
    console.log('BLE scan stopped');
};

/**
 * Connect to a BLE device
 * @param device The device to connect to
 */
const connectToDevice = async (device: Device) => {
    try {
        // Stop scanning before connecting
        stopScan();
        
        console.log(`Connecting to device: ${device.name || device.localName || 'Unknown'} (${device.id})`);

        // Connect to the device
        const connectedDevice = await device.connect();
        console.log('Connected, discovering services and characteristics...');

        // Discover all services and characteristics
        const discoveredDevice = await connectedDevice.discoverAllServicesAndCharacteristics();
        console.log('Successfully connected to device');

        return discoveredDevice;
    } catch (error) {
        console.error('Connection error:', error);
        throw error;
    }
};

/**
 * Disconnect from a device
 * @param device The device to disconnect from
 */
const disconnectDevice = async (device: Device) => {
    if (device) {
        try {
            await device.cancelConnection();
            console.log(`Disconnected from device (${device.id})`);
            return true;
        } catch (error) {
            console.error('Disconnect error:', error);
            return false;
        }
    }
    return false;
};

/**
 * Start monitoring a characteristic for updates
 * @param device The connected device
 * @param onDataReceived Callback function for when data is received
 */
const startStreamingData = async (
    device: Device,
    serviceUUID: string = DATA_SERVICE_UUID,
    characteristicUUID: string = DATA_CHARACTERISTIC_UUID,
    onDataReceived: (error: BleError | null, characteristic: Characteristic | null) => void
) => {
    if (!device) {
        console.log('No device connected');
        return false;
    }

    try {
        // Set up notification for the characteristic
        device.monitorCharacteristicForService(
            serviceUUID,
            characteristicUUID,
            onDataReceived
        );

        console.log(`Monitoring started for characteristic: ${characteristicUUID}`);
        return true;
    } catch (error) {
        console.error('Failed to set up monitoring:', error);
        return false;
    }
};

/**
 * Utility function to decode base64 data from characteristics
 */
const decodeBase64 = (value: string) => {
    try {
        const bytes = base64.toByteArray(value);
        return String.fromCharCode.apply(null, Array.from(bytes));
    } catch (error) {
        console.error('Error decoding base64:', error);
        return '';
    }
};

/**
 * Check if Bluetooth is enabled
 */
const checkBluetoothEnabled = async () => {
    const state = await bleManager.state();
    return state === 'PoweredOn';
};

/**
 * Read value from a characteristic
 */
const readCharacteristic = async (
    device: Device,
    serviceUUID: string,
    characteristicUUID: string
) => {
    try {
        const characteristic = await device.readCharacteristicForService(
            serviceUUID,
            characteristicUUID
        );

        return characteristic;
    } catch (error) {
        console.error('Error reading characteristic:', error);
        throw error;
    }
};

/**
 * Write value to a characteristic
 */
const writeCharacteristic = async (
    device: Device,
    serviceUUID: string,
    characteristicUUID: string,
    value: string,
    withResponse: boolean = true
) => {
    try {
        // Convert string to base64
        const bytes = new Uint8Array(value.length); 
        for (let i = 0; i < value.length; i++) { bytes[i] = value.charCodeAt(i); } 
        const base64Value = base64.fromByteArray(bytes);

        await device.writeCharacteristicWithResponseForService(
            serviceUUID,
            characteristicUUID,
            base64Value
        );

        return true;
    } catch (error) {
        console.error('Error writing to characteristic:', error);
        throw error;
    }
};

export const BleService = {
    requestPermissions,
    scanForDevices,
    stopScan,
    connectToDevice,
    disconnectDevice,
    startStreamingData,
    checkBluetoothEnabled,
    decodeBase64,
    readCharacteristic,
    writeCharacteristic,
    bleManager
}; 
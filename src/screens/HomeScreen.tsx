import React, { useState, useRef, useMemo, useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Device } from 'react-native-ble-plx';
import { BleService } from 'services/ble-plx-service';
import { NordicDFU, DFUEmitter } from 'react-native-nordic-dfu';

const HomeScreen = () => {
  const [device, setDevice] = useState<Device | null>(null);
  const [percentage, setPercentage] = useState(0);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]);
  const [bluetoothEnabled, setBluetoothEnabled] = useState<boolean | null>(null);

  // Refs for timeouts
  const scanTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Function to check if device is a duplicate in our list
  const isDuplicateDevice = (devices: Device[], nextDevice: Device) =>
    devices.findIndex((device) => nextDevice.id === device.id) > -1;

  // Sorted devices - sort by signal strength (stronger first) and then by name
  const sortedDevices = useMemo(() => {
    return [...devices].sort((a, b) => {
      // First prioritize connected device
      if (device) {
        if (a.id === device.id) return -1;
        if (b.id === device.id) return 1;
      }

      // Then sort by signal strength (RSSI)
      // Note: RSSI is negative, so higher values (closer to 0) are stronger
      const rssiA = a.rssi || -100;
      const rssiB = b.rssi || -100;

      if (rssiA !== rssiB) {
        return rssiB - rssiA; // Stronger signal first
      }

      // If signal strength is equal, sort by name
      const nameA = (a.name || a.localName || '').toLowerCase();
      const nameB = (b.name || b.localName || '').toLowerCase();

      // Devices with names come first
      if (nameA && !nameB) return -1;
      if (!nameA && nameB) return 1;

      // Then alphabetically
      return nameA.localeCompare(nameB);
    });
  }, [devices, device]);

  useEffect(() => {
    async function setupBle() {
      console.log('App: useEffect setupBle started.');
      try {
        // Request permissions first
        console.log('App: Requesting permissions...');
        const permissionsGranted = await BleService.requestPermissions();
        console.log('App: BLE permissions status:', permissionsGranted);

        if (!permissionsGranted) {
          Alert.alert(
            'Permission Required',
            'Bluetooth permissions are required for this app',
            [{ text: 'OK' }]
          );
          return;
        }

        // Now check if Bluetooth is enabled
        console.log('App: Checking initial Bluetooth state...');
        const isEnabled = await BleService.checkBluetoothEnabled();
        console.log('App: Initial Bluetooth check result:', isEnabled);
        setBluetoothEnabled(isEnabled);

        if (!isEnabled) {
          Alert.alert(
            'Bluetooth Required',
            'Please enable Bluetooth to use this app',
            [{ text: 'OK' }]
          );
        }
      } catch (error) {
        console.error('Failed to initialize BLE:', error);
        Alert.alert('Bluetooth Error', 'Failed to initialize Bluetooth services');
      }
    }

    setupBle();

    // Clean up when component unmounts
    return () => {
      if (scanTimeoutRef.current) {
        clearTimeout(scanTimeoutRef.current);
        scanTimeoutRef.current = null;
      }

      // Stop any ongoing scan
      try {
        BleService.stopScan();
      } catch (error) {
        console.error('Error during cleanup:', error);
      }

      console.log('Cleanup: Stopped scan and cleared timeouts.');
    };
  }, []);

  // Start scanning for devices
  const startScan = async () => {
    console.log('App: startScan function called.');
    try {
      // Check if Bluetooth is enabled
      const isBluetoothEnabled = await BleService.checkBluetoothEnabled();
      setBluetoothEnabled(isBluetoothEnabled);

      if (!isBluetoothEnabled) {
        console.log('Bluetooth is not enabled');
        Alert.alert(
          'Bluetooth Required',
          'Please enable Bluetooth to scan for devices',
          [{ text: 'OK' }]
        );
        return;
      }

      // Clear current device list before starting new scan
      setDevices([]);
      setIsScanning(true);

      console.log('App: Starting BLE scan...');

      // Start scanning with a callback for found devices
      BleService.scanForDevices(
        null, // No name filter - show all devices
        (discoveredDevice) => {
          console.log('Device found:', discoveredDevice.name || discoveredDevice.localName || 'Unknown');

          // Add to state if not a duplicate
          setDevices(prevDevices => {
            if (!isDuplicateDevice(prevDevices, discoveredDevice)) {
              return [...prevDevices, discoveredDevice];
            }
            return prevDevices;
          });
        },
        // Callback when scan completes
        () => {
          console.log('Scan complete');
          setIsScanning(false);
        }
      );

      // Also set a backup timeout to update UI if the callback fails
      scanTimeoutRef.current = setTimeout(() => {
        setIsScanning(false);
      }, 16000);

    } catch (error) {
      console.error('App: Scan error:', error);
      Alert.alert('Scan Failed', 'Could not start scanning for devices.');
      setIsScanning(false);
    }
  };

  // Stop scanning for devices
  const stopScan = () => {
    console.log('App: stopScan function called.');

    if (scanTimeoutRef.current) {
      clearTimeout(scanTimeoutRef.current);
      scanTimeoutRef.current = null;
    }

    try {
      BleService.stopScan();
      console.log('App: Scan stopped');
    } catch (error) {
      console.error('App: Stop scan error:', error);
    } finally {
      setIsScanning(false);
    }
  };

  // Connect to selected device
  const connectToDevice = async (selectedDevice: Device) => {
    // Stop scanning before connecting
    if (isScanning) {
      console.log('Stopping scan before connecting...');
      stopScan();
    }

    try {
      setIsConnecting(true);
      console.log('Connecting to device:', selectedDevice.name || selectedDevice.localName || 'Unknown Device');

      const connectedDevice = await BleService.connectToDevice(selectedDevice);
      console.log('Connected to device:', connectedDevice.id);

      // Log all services and characteristics
      console.log('Discovering services...');
      const services = await connectedDevice.services();
      console.log('Found services:', services.map(service => ({
        uuid: service.uuid,
        isPrimary: service.isPrimary
      })));

      // Log characteristics for each service
      for (const service of services) {
        console.log(`\nService: ${service.uuid}`);
        const characteristics = await service.characteristics();
        console.log('Characteristics:', characteristics.map(char => ({
          uuid: char.uuid,
          isReadable: char.isReadable,
          isWritableWithResponse: char.isWritableWithResponse,
          isWritableWithoutResponse: char.isWritableWithoutResponse,
          isNotifiable: char.isNotifiable,
          isIndicatable: char.isIndicatable
        })));
      }

      setDevice(connectedDevice);
      Alert.alert('Success', 'Successfully connected to device');
    } catch (error) {
      console.error('Connection error:', error);
      Alert.alert('Connection Failed', 'Could not connect to the device. Please try again.');
    } finally {
      setIsConnecting(false);
    }
  };

  // Disconnect from device
  const disconnectFromDevice = async () => {
    if (!device) return;

    try {
      await BleService.disconnectDevice(device);
      setDevice(null);
      Alert.alert('Disconnected', 'Device has been disconnected.');
    } catch (error) {
      console.error('Disconnect error:', error);
      Alert.alert('Disconnect Failed', 'Could not disconnect from the device.');
    }
  };

  // Upload firmware to device using Nordic DFU
  const uploadFirmware = async () => {
    if (!device) {
      Alert.alert('No Device Connected', 'Please connect to a device first');
      return;
    }

    let progressListener: any = null;
    let stateListener: any = null;

    try {
      setIsUpdating(true);
      setPercentage(0);

      // Load firmware asset
      console.log('Step 1: Loading firmware asset (f.bin)...');
      let firmwarePath: string;

      try {
        firmwarePath = require('../assets/f.bin');
      } catch (error) {
        throw new Error('Failed to load firmware asset. Make sure f.bin exists in src/assets/');
      }

      if (!firmwarePath) {
        throw new Error('Firmware path is null or undefined');
      }

      console.log('Step 2: Asset loaded successfully');
      console.log('Firmware path:', firmwarePath);

      // Set up DFU event listeners
      console.log('Step 3: Setting up DFU event listeners...');

      // Listen for DFU progress updates
      progressListener = DFUEmitter.addListener(
        'DFUProgress',
        (event: any) => {
          const percent = event.percent || 0;
          console.log(`DFU progress: ${percent}%`);
          // Validate progress value
          const validProgress = Math.max(0, Math.min(100, Math.round(percent)));
          // Use setTimeout to ensure state update happens on main thread (fixes Android issue)
          setTimeout(() => {
            setPercentage(validProgress);
          }, 0);
        }
      );

      // Listen for DFU state changes
      stateListener = DFUEmitter.addListener(
        'DFUStateChanged',
        (event: any) => {
          const state = event.state || '';
          console.log('DFU State:', state);

          // Handle different states
          switch (state) {
            case 'CONNECTING':
              console.log('🔗 Connecting to device...');
              break;
            case 'DFU_PROCESS_STARTING':
              console.log('🚀 Starting DFU process...');
              break;
            case 'ENABLING_DFU_MODE':
              console.log('⚙️ Enabling DFU mode...');
              break;
            case 'DFU_STATE_UPLOADING':
              console.log('📤 Uploading firmware...');
              break;
            case 'FIRMWARE_VALIDATING':
              console.log('✓ Validating firmware...');
              break;
            case 'DEVICE_DISCONNECTING':
              console.log('🔄 Device disconnecting...');
              break;
            case 'DFU_COMPLETED':
              console.log('🎉 DFU completed successfully!');
              break;
            case 'DFU_ABORTED':
              console.log('❌ DFU aborted');
              break;
            default:
              console.log(`📱 State: ${state}`);
          }
        }
      );

      // Start the DFU process
      console.log('Step 4: Starting Nordic DFU firmware update...');
      console.log('Device ID:', device.id);
      console.log('Firmware path:', firmwarePath);

      await NordicDFU.startDFU({
        deviceAddress: String(device.id),
        deviceName: device.name || device.localName || 'Unknown Device',
        filePath: firmwarePath,
      });

      console.log('Step 5: Nordic DFU update completed successfully');
      setPercentage(100);
      Alert.alert('Update Complete', 'Device firmware has been updated successfully');

      // Disconnect and clean up
      try {
        await BleService.disconnectDevice(device);
        setDevice(null);
      } catch (error) {
        console.error('Disconnect error:', error);
        Alert.alert('Disconnect Failed', 'Could not disconnect from the device.');
      }
    } catch (error) {
      console.error('Nordic DFU update error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';

      if (errorMessage.toLowerCase().includes('timeout') || errorMessage.toLowerCase().includes('connection')) {
        Alert.alert(
          'Upload May Have Succeeded',
          'The firmware upload may have completed successfully but the device disconnected during reboot. Please check if your device is running the new firmware version.',
          [
            { text: 'OK', style: 'default' }
          ]
        );
      } else {
        Alert.alert('Update Failed', `Failed to update device firmware: ${errorMessage}`);
      }
    } finally {
      // Clean up listeners
      if (progressListener) {
        progressListener.remove();
      }
      if (stateListener) {
        stateListener.remove();
      }
      // Remove all DFU listeners to ensure clean state
      DFUEmitter.removeAllListeners('DFUProgress');
      DFUEmitter.removeAllListeners('DFUStateChanged');
      setIsUpdating(false);
    }
  };


  // Render device item for the list
  const renderDeviceItem = ({ item }: { item: Device }) => {
    // Calculate signal strength level (0-4)
    const rssi = item.rssi || -100;
    const signalLevel = rssi > -60 ? 4 : rssi > -70 ? 3 : rssi > -80 ? 2 : rssi > -90 ? 1 : 0;

    return (
      <TouchableOpacity
        style={[styles.deviceItem, device?.id === item.id && styles.connectedDeviceItem]}
        disabled={isConnecting || isUpdating}
        onPress={() => connectToDevice(item)}
      >
        <View style={styles.deviceItemContent}>
          <Text style={styles.deviceName}>{item.name || item.localName || 'Unknown Device'}</Text>
          <Text style={styles.deviceId}>ID: {item.id}</Text>
          <View style={styles.deviceDetails}>
            <View style={styles.signalContainer}>
              <Text style={styles.deviceRssi}>{rssi} dBm</Text>
              <View style={styles.signalStrength}>
                {[...Array(5)].map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.signalBar,
                      i < signalLevel ? styles.signalBarActive : styles.signalBarInactive,
                      { height: 3 + (i * 2) }
                    ]}
                  />
                ))}
              </View>
            </View>
            {device?.id === item.id && (
              <View style={styles.connectedIndicator}>
                <Text style={styles.connectedText}>Connected</Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  // Render the device list header
  const renderListHeader = () => (
    <View style={styles.listContent}>
      <Text style={styles.title}>BLE Firmware Update</Text>

      {/* Bluetooth Status Indicator */}
      <View style={styles.statusCard}>
        <Text style={styles.statusLabel}>Bluetooth Status</Text>
        <View style={[
          styles.statusIndicator,
          bluetoothEnabled ? styles.statusEnabled : styles.statusDisabled
        ]}>
          <Text style={styles.statusText}>
            {bluetoothEnabled === null ? 'Unknown' : bluetoothEnabled ? 'Enabled' : 'Disabled'}
          </Text>
        </View>
      </View>

      {/* Scan Controls */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Available Devices</Text>

        <View style={styles.controlRow}>
          <TouchableOpacity
            style={[styles.primaryButton, (isScanning || isUpdating) && styles.disabledButton]}
            onPress={startScan}
            disabled={isScanning || isUpdating}
          >
            <Text style={styles.buttonText}>
              {isScanning ? 'Scanning...' : 'Scan for Devices'}
            </Text>
            {isScanning && <ActivityIndicator size="small" color="#fff" style={styles.activityIndicator} />}
          </TouchableOpacity>

          {isScanning && (
            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={stopScan}
            >
              <Text style={styles.buttonText}>Stop</Text>
            </TouchableOpacity>
          )}
        </View>

        {devices.length > 0 && (
          <View style={styles.listHeader}>
            <Text style={styles.listHeaderText}>
              Devices sorted by signal strength
            </Text>
          </View>
        )}
      </View>
    </View>
  );

  // Render Empty component when no devices
  const renderEmptyComponent = () => {
    if (devices.length === 0 && !isScanning) {
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyStateText}>No devices found</Text>
          <Text style={styles.emptyStateSubtext}>Tap "Scan for Devices" to begin searching</Text>
        </View>
      );
    }
    return null;
  };

  // Render device info and firmware section at the bottom
  const renderListFooter = () => (
    device ? (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Connected Device</Text>

        <View style={styles.connectedDeviceInfo}>
          <Text style={styles.deviceInfoLabel}>Name:</Text>
          <Text style={styles.deviceInfoValue}>{device.name || device.localName || 'Unknown'}</Text>
        </View>

        <View style={styles.connectedDeviceInfo}>
          <Text style={styles.deviceInfoLabel}>ID:</Text>
          <Text style={styles.deviceInfoValue}>{device.id}</Text>
        </View>

        <View style={styles.connectedDeviceInfo}>
          <Text style={styles.deviceInfoLabel}>Signal:</Text>
          <Text style={styles.deviceInfoValue}>{device.rssi || '-'} dBm</Text>
        </View>

        {/* Firmware Update Section */}
        <View style={styles.firmwareSection}>
          <Text style={styles.firmwareSectionTitle}>Firmware Update</Text>

          {isUpdating && (
            <View style={styles.progressContainer}>
              <Text style={styles.progressText}>{percentage}%</Text>
              <View style={styles.progressBar}>
                <View style={[styles.progressFill, { width: `${percentage}%` }]} />
              </View>
            </View>
          )}

          <View style={styles.actionButtons}>
            <TouchableOpacity
              style={[styles.primaryButton, isUpdating && styles.disabledButton]}
              onPress={uploadFirmware}
              disabled={isUpdating}
            >
              <Text style={styles.buttonText}>
                {isUpdating ? 'Updating...' : 'Update Firmware'}
              </Text>
              {isUpdating && <ActivityIndicator size="small" color="#fff" style={styles.activityIndicator} />}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.dangerButton, isUpdating && styles.disabledButton]}
              onPress={disconnectFromDevice}
              disabled={isUpdating}
            >
              <Text style={styles.buttonText}>Disconnect</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    ) : null
  );

  return (
    <SafeAreaProvider style={styles.container}>
      <FlatList
        style={styles.flatList}
        contentContainerStyle={styles.contentContainer}
        data={device ? [] : sortedDevices}
        renderItem={renderDeviceItem}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={renderListHeader}
        ListEmptyComponent={renderEmptyComponent}
        ListFooterComponent={renderListFooter}
      />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  flatList: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
    paddingTop: 60,
  },
  listContent: {
    marginBottom: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    marginBottom: 24,
    textAlign: 'center',
    color: '#0A2463',
  },

  // Cards
  card: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 16,
    color: '#0A2463',
  },

  // Status Card
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  statusLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0A2463',
  },
  statusIndicator: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  statusEnabled: {
    backgroundColor: '#28a745',
  },
  statusDisabled: {
    backgroundColor: '#dc3545',
  },
  statusText: {
    color: 'white',
    fontWeight: 'bold',
    fontSize: 14,
  },

  // Controls
  controlRow: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  primaryButton: {
    flex: 1,
    backgroundColor: '#3490dc',
    borderRadius: 8,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  secondaryButton: {
    backgroundColor: '#6c757d',
    borderRadius: 8,
    height: 48,
    width: 80,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  dangerButton: {
    flex: 1,
    backgroundColor: '#dc3545',
    borderRadius: 8,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  disabledButton: {
    backgroundColor: '#b5b5b5',
  },
  buttonText: {
    color: 'white',
    fontWeight: '600',
    fontSize: 16,
  },
  activityIndicator: {
    marginLeft: 8,
  },

  // Empty State
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'white',
    borderRadius: 12,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  emptyStateText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#6c757d',
    marginBottom: 8,
  },
  emptyStateSubtext: {
    fontSize: 14,
    color: '#6c757d',
    textAlign: 'center',
  },

  // Device List
  deviceListContainer: {
    maxHeight: 300,
  },
  listHeader: {
    backgroundColor: '#f0f4f8',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 4,
    marginBottom: 8,
  },
  listHeaderText: {
    fontSize: 12,
    color: '#6c757d',
    fontWeight: '500',
  },
  deviceList: {
    width: '100%',
  },
  deviceListContent: {
    paddingBottom: 8,
  },
  deviceItem: {
    padding: 14,
    marginBottom: 8,
    backgroundColor: 'white',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  connectedDeviceItem: {
    borderColor: '#3490dc',
    borderWidth: 2,
  },
  deviceItemContent: {
    flex: 1,
  },
  deviceName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  deviceId: {
    fontSize: 14,
    color: '#6c757d',
    marginBottom: 8,
  },
  deviceDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  deviceRssi: {
    fontSize: 14,
    color: '#6c757d',
  },
  connectedIndicator: {
    backgroundColor: '#28a745',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  connectedText: {
    color: 'white',
    fontSize: 12,
    fontWeight: 'bold',
  },

  // Signal Container
  signalContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  signalStrength: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginLeft: 8,
    height: 12,
  },
  signalBar: {
    width: 3,
    marginHorizontal: 1,
    borderRadius: 1,
  },
  signalBarActive: {
    backgroundColor: '#28a745',
  },
  signalBarInactive: {
    backgroundColor: '#e0e0e0',
  },

  // Connected Device Information
  connectedDeviceInfo: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  deviceInfoLabel: {
    width: 70,
    fontWeight: 'bold',
    color: '#333',
  },
  deviceInfoValue: {
    flex: 1,
    color: '#333',
  },

  // Firmware Section
  firmwareSection: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  firmwareSectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 16,
    color: '#0A2463',
  },
  progressContainer: {
    marginBottom: 16,
  },
  progressText: {
    textAlign: 'center',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
    color: '#333',
  },
  progressBar: {
    height: 12,
    backgroundColor: '#e0e0e0',
    borderRadius: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#28a745',
  },
  actionButtons: {
    flexDirection: 'row',
  },
});

export default HomeScreen;

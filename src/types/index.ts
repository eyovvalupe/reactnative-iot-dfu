export interface Device {
  id: string;
  name: string;
  rssi: number;
  isConnected: boolean;
}

export interface FirmwareFile {
  name: string;
  size: number;
  path: string;
}

export interface UpdateProgress {
  current: number;
  total: number;
  percentage: number;
  status: string;
}

export interface SelectedDevice {
    id: string;
    name: string;
    rssi: number;
    isConnected: boolean;
}
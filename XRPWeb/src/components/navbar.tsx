// Copyright (c) Experiential Inc. and other XRP contributors.
// Open Source Software; you can modify and share it under the terms of the
// GNU General Public License v.3.
// See https://www.gnu.org/licenses/
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
// See the GNU General Public License for more details
import logo from '@assets/images/xrpstickerbot.png';
import fileadd from '@assets/images/file_add.svg';
import fileupload from '@assets/images/upload_file.svg';
import fileexport from '@assets/images/fileexport.svg';
import filesave from '@assets/images/file_save.svg';
import filesaveas from '@assets/images/save_as.svg';
import fontplus from '@assets/images/text_increase.svg';
import fontminus from '@assets/images/text_decrease.svg';
import userguide from '@assets/images/developer_guide.svg';
import apilink from '@assets/images/api.svg';
import python from '@assets/images/python.svg';
import convert from '@assets/images/convert.svg';
import dashboard from '@assets/images/dashboard.svg';
import drivers from '@assets/images/drivers.svg';
import forum from '@assets/images/forum.svg';
import curriculum from '@assets/images/curriculum.svg';
import changelog from '@assets/images/changelog.svg';
import settings from '@assets/images/settings.svg';
import chatbot from '@assets/images/chatbot.svg';
import gamepad from '@assets/images/gamepad.svg';
import { TiArrowSortedDown } from 'react-icons/ti';
import { IoPlaySharp } from 'react-icons/io5';
import { MdMoreVert } from 'react-icons/md';
import { IoStop } from 'react-icons/io5';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Dialog from '@components/dialogs/dialog';
import ConnectionDlg from '@/components/dialogs/connectiondlg';
import FileSaveAsDialg from '@/components/dialogs/filesaveasdlg';
import {
    ConnectionType,
    ConnectionCMD,
    NewFileData,
    FileType,
    FileData,
    EditorType,
    FontSize,
} from '@/utils/types';
import { useFilePicker } from 'use-file-picker';
import { MenuDataItem } from '@/widgets/menutypes';
import MenuItem from '@/widgets/menu';
import AppMgr, { EventType, LoginStatus } from '@/managers/appmgr';
import { ConnectionState } from '@/connections/connection';
import SettingsDlg from '@/components/dialogs/settings';
import NewFileDlg from '@/components/dialogs/newfiledlg';
import { Constants } from '@/utils/constants';
import { CommandToXRPMgr } from '@/managers/commandstoxrpmgr';
import UploadFileDlg from '@/components/dialogs/uploadfiledlg';
import EditorMgr, { EditorSession, EdSearchParams } from '@/managers/editormgr';
import { useLocalStorage } from 'usehooks-ts';
import { StorageKeys } from '@/utils/localstorage';
import FileSaver from 'file-saver';
import PowerSwitchAlert from '@/components/dialogs/power-switchdlg';
import ViewPythonDlg from '@/components/dialogs/view-pythondlg';
import AlertDialog from '@/components/dialogs/alertdlg';
import BatteryBadDlg from '@/components/dialogs/battery-baddlg';
import ProgressDlg from '@/components/dialogs/progressdlg';
import ConfirmationDlg from '@components/dialogs/confirmdlg';
import UpdateDlg from '@components/dialogs/updatedlg';
import React from 'react';
import { CreateEditorTab } from '@/utils/editorUtils';
import ChangeLogDlg from '@components/dialogs/changelog';
import { Actions, IJsonTabNode } from 'flexlayout-react';
import { fireGoogleUserTree, getUsernameFromEmail } from '@/utils/google-utils';
import XRPDriverInstallDlg from '@components/dialogs/driver-installs';
import powerswitch_standard from '@assets/images/XRP-nonbeta-controller-power.jpg';
import powerswitch_beta from '@assets/images/XRP_Controller-Power.jpg';
import xrpRunSelector from '@assets/images/xrp-run-selector.png';
import BusyDialog from '@components/dialogs/busydlg';
import BluetoothConnectionGameDialog from '@components/dialogs/BluetoothConnectionGameDialog';
import BluetoothRepairDialog from '@components/dialogs/BluetoothRepairDialog';
import { UAParser } from 'ua-parser-js';
import backup_restore from '@assets/images/backup_restore.svg';
import BackupRestoreDlg from '@components/dialogs/backup-restoredlg';
import BackupDlg from '@components/dialogs/backupdlg';
import RestoreDlg from '@components/dialogs/restoredlg';
import MultiRobotSaveDialog from '@/components/dialogs/multi-robot-save-dialog';
import type {
    IDERobotTargetSnapshot,
    MultiRobotEditorRequest,
    MultiRobotSaveRequest,
} from '@/connections/ideRobotTypes';
import { blocklyToPython } from '@components/blockly/blocklyCodegen';

type NavBarProps = {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    layoutref: any;
};

type RunTarget = 'default' | 'this' | 'all';

let hasSubscribed = false;

function syncBlocklySessionContent(session: EditorSession | undefined): void {
    if (session?.type !== EditorType.BLOCKLY || !session.workspace) return;
    const code = blocklyToPython(session.workspace);
    EditorMgr.getInstance().SaveToLocalStorage(session, code);
}

/**
 * NavBar component - create the navigation bar
 * @param layoutref
 * @returns
 */
function NavBar({ layoutref }: NavBarProps) {
    const { t } = useTranslation();
    const [isMoreMenuOpen, setMoreMenuOpen] = useState(false);
    const [isConnected, setConnected] = useState(false);
    const [isLogin, setLogin] = useState(false);
    const [isRunning, setRunning] = useState(false);
    const [isStopping, setIsStopping] = useState(false);
    const [isBlockly, setBlockly] = useState(false);
    const [isOtherTab, setIsOtherTab] = useState(false);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [isDlgOpen, setDlgOpen] = useState(false);
    const [isGamepadConnected, setGamepadConnected] = useState<boolean>(false);
    const [dialogContent, setDialogContent] = useState<React.ReactNode>(null);
    const { openFilePicker, loading, errors } = useFilePicker({
        multiple: true,
        accept: ['.py', '.blocks'],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onFilesSuccessfullySelected: (data: any) => {
            console.log(data.plainFiles);
            const fileData: FileData[] = [];
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            data.filesContent.forEach((content: any) => {
                console.log(content.path);
                fileData.push({ name: content.path, content: content.content });
            });
            setDialogContent(<UploadFileDlg files={fileData} toggleDialog={toggleDialog} />);
            setDlgOpen(true);
        },
    });
    const [xprID, setXrpId] = useState<{ platform?: string; XRPID?: string } | null>(null);
    const [activeTab, setActiveTab] = useLocalStorage(StorageKeys.ACTIVETAB, '');
    const authService = AppMgr.getInstance().authService;
    const driveService = AppMgr.getInstance().driveService;
    const dropdownRef = useRef<HTMLDivElement>(null);
    const stoppingRef = useRef(false);
    const browserCheckRef = useRef(false);
    const multiRunSessionIdsRef = useRef<string[]>([]);
    const bluetoothFileReads = useRef(new Set<string>());
    const [bluetoothFileProgress, setBluetoothFileProgress] = useState<{
        key: string;
        name: string;
        percent?: number;
        remainingSeconds?: number;
    } | null>(null);
    const runChoiceRef = useRef<HTMLDivElement>(null);
    const [isRunChoiceOpen, setRunChoiceOpen] = useState(false);
    const [runChoicePosition, setRunChoicePosition] = useState({ top: 0, right: 0 });
    const [isSomeRobotRunDialogOpen, setSomeRobotRunDialogOpen] = useState(false);
    const [someRobotRunTargets, setSomeRobotRunTargets] = useState<IDERobotTargetSnapshot[]>([]);
    const [selectedSomeRobotSessionIds, setSelectedSomeRobotSessionIds] = useState<string[]>([]);
    const [, setMultiRobotRunChoiceEnabled] = useState(
        () => AppMgr.getInstance().isMultiRobotRunChoiceEnabled(),
    );
    const activeEditorSession = EditorMgr.getInstance().getEditorSession(activeTab);
    const isMultiRobotMode = Boolean(activeEditorSession?.multiRobotSessionIds?.length);
    const syncActiveRunningState = () => {
        setRunning(AppMgr.getInstance().getActiveRobotRuntimeState() !== 'idle');
    };

    // Check for Web Serial API support once on component mount.
    useEffect(() => {
        if (browserCheckRef.current) return;
        browserCheckRef.current = true;

        const parser = new UAParser();
        const browser = parser.getResult().browser;
        if (!('serial' in navigator)) {
            setDialogContent(
                <AlertDialog
                    alertMessage={t('firefox-not-supported', { browser: browser.name })}
                    toggleDialog={toggleDialog}
                />,
            );
            toggleDialog();
        }
    }, [t]);

    useEffect(() => {
        stoppingRef.current = isStopping;
    }, [isStopping]);

    useEffect(() => {
        if (!hasSubscribed) {
            // subscribe to the connection event
            AppMgr.getInstance().on(EventType.EVENT_CONNECTION_STATUS, async (state: string) => {
                if (state === ConnectionState.Connected.toString()) {
                    // clear the existing last file save time for Google Drive files
                    EditorMgr.getInstance().clearLastFileSaveTime();
                    setConnected(true);
                    syncActiveRunningState();
                } else if (state === ConnectionState.Disconnected.toString() || state === ConnectionState.Busy.toString()) {
                    setConnected(false);
                    setRunning(false);
                    setXrpId(null);
                }
            });

            AppMgr.getInstance().on(EventType.EVENT_ISRUNNING, (running: string) => {
                setRunning(running === 'running');
            });

            AppMgr.getInstance().on(EventType.EVENT_ID, (id: string) => {
                setXrpId(JSON.parse(id));
            });

            AppMgr.getInstance().on(EventType.EVENT_EDITOR, (type: EditorType) => {
                if (type === EditorType.BLOCKLY) {
                    setBlockly(true);
                    setIsOtherTab(false);
                } else if (type === EditorType.PYTHON) {
                    setBlockly(false);
                    setIsOtherTab(false);
                } else {
                    setIsOtherTab(true);
                }
            });

            AppMgr.getInstance().on(EventType.EVENT_CREATE_MULTI_ROBOT_EDITOR, (serialized: string) => {
                const request = JSON.parse(serialized) as MultiRobotEditorRequest;
                const filetype = request.fileType === 'blockly' ? FileType.BLOCKLY : FileType.PYTHON;
                const initialContent = request.fileType === 'python'
                    ? '# Multi-XRP program: Run executes this file on every assigned robot.\n'
                    : undefined;
                const newFileData: NewFileData = {
                    parentId: '',
                    name: request.name,
                    path: `/${request.name}`,
                    filetype,
                    content: initialContent,
                    robotSessionId: null,
                    multiRobotSessionIds: request.sessionIds,
                };
                const tabId = CreateEditorTab(newFileData, layoutref);
                setActiveTab(tabId);
            });

            AppMgr.getInstance().on(EventType.EVENT_MULTI_ROBOT_SAVE_REQUEST, (serialized: string) => {
                const request = JSON.parse(serialized) as MultiRobotSaveRequest;
                setDialogContent(
                    <MultiRobotSaveDialog
                        editorId={request.editorId}
                        code={request.code}
                        onClose={toggleDialog}
                    />,
                );
                if (!dialogRef.current?.open) dialogRef.current?.showModal();
            });

            AppMgr.getInstance().on(EventType.EVENT_OPEN_FILE, async (filePathDataJson: string) => {
                const filePathData = JSON.parse(filePathDataJson);
                const filename = filePathData.xrpPath.split('/').pop();
                const app = AppMgr.getInstance();
                const robotSessionId = app.getActiveRobotSessionId();
                const searchParams: EdSearchParams = {
                    name: filename,
                    path: filePathData.xrpPath,
                    robotSessionId,
                };
                if (filename && EditorMgr.getInstance().hasEditorSessionByName(searchParams)) {
                    EditorMgr.getInstance().SelectEditorTabByName(searchParams);
                    return;
                }
                const fileType = filename?.includes('.blocks') ? FileType.BLOCKLY : FileType.PYTHON;
                const mewFileData: NewFileData = {
                    parentId: '',
                    path: filePathData.xrpPath,
                    gpath: filePathData.gPath,
                    gparentId: filePathData.gparentId,
                    name: filename || '',
                    filetype: fileType,
                    robotSessionId,
                };
                const connection = app.getConnection();
                if (!authService.isLogin && fileType === FileType.PYTHON &&
                    app.getConnectionType() === ConnectionType.BLUETOOTH) {
                    const key = JSON.stringify([robotSessionId, mewFileData.path]);
                    const captureDiagnostic = /^lectura_bluetooth_larga(?:\s*\(\d+\))?\.py$/i.test(mewFileData.name) &&
                        new URLSearchParams(window.location.search).get('bleReadDiagnostic') === '1';
                    const sameRobotSelected = () => app.getConnection() === connection &&
                        app.getActiveRobotSessionId() === robotSessionId;
                    const openBluetoothFile = async (capture: boolean) => {
                        if (bluetoothFileReads.current.has(key)) return;
                        bluetoothFileReads.current.add(key);
                        let diagnosticJson: string | undefined;
                        try {
                            if (!sameRobotSelected()) {
                                throw new Error('Select the original XRP and open the file again.');
                            }
                            if (!app.isActiveIDERobotReady() || app.getActiveRobotRuntimeState() !== 'idle') {
                                throw new Error('Wait for this XRP to finish connecting or running before opening a file.');
                            }
                            const commands = CommandToXRPMgr.getInstance();
                            if (commands.BUSY) throw new Error('The XRP is busy. Wait for the current operation to finish.');
                            const startedAt = performance.now();
                            setBluetoothFileProgress({ key, name: mewFileData.name });
                            const bytes = await commands.openBluetoothFile(
                                mewFileData.path,
                                connection,
                                capture ? (json) => { diagnosticJson = json; } : undefined,
                                (verified, total) => {
                                    const elapsedSeconds = (performance.now() - startedAt) / 1000;
                                    setBluetoothFileProgress({
                                        key,
                                        name: mewFileData.name,
                                        percent: total === 0 ? 100 : Math.floor(verified / total * 100),
                                        remainingSeconds: verified > 0 && verified < total
                                            ? Math.ceil(elapsedSeconds * (total - verified) / verified)
                                            : undefined,
                                    });
                                },
                            );
                            if (sameRobotSelected()) {
                                mewFileData.content = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
                                const tabId = CreateEditorTab(mewFileData, layoutref);
                                setActiveTab(tabId);
                            }
                            if (diagnosticJson) {
                                setDialogContent(<AlertDialog
                                    alertMessage="The XRP file read completed."
                                    diagnosticJson={diagnosticJson}
                                    toggleDialog={toggleDialog}
                                />);
                                if (!dialogRef.current?.open) dialogRef.current?.showModal();
                            }
                        } catch (error) {
                            setDialogContent(<AlertDialog
                                alertMessage={error instanceof Error ? error.message : String(error)}
                                diagnosticJson={diagnosticJson}
                                onCaptureDiagnostic={diagnosticJson === undefined && sameRobotSelected() ? () => {
                                    toggleDialog();
                                    void openBluetoothFile(true);
                                } : undefined}
                                toggleDialog={toggleDialog}
                            />);
                            if (!dialogRef.current?.open) dialogRef.current?.showModal();
                        } finally {
                            setBluetoothFileProgress((progress) => progress?.key === key ? null : progress);
                            bluetoothFileReads.current.delete(key);
                        }
                    };
                    await openBluetoothFile(captureDiagnostic);
                    return;
                }
                const tabId = CreateEditorTab(mewFileData, layoutref);
                setActiveTab(tabId);
                // Need to access the connection status directly from the manager because the React isConnected state available
                // isn't available in the thread context
                const isConnected = AppMgr.getInstance().getConnection()?.isConnected();
                if (authService.isLogin) {
                    // get the content from Google Drive
                    await loadGoogleEditor(mewFileData, fileType, filename);
                } else if (isConnected) {
                    await CommandToXRPMgr.getInstance()
                        .getFileContents(filePathData.xrpPath)
                        .then((content) => {
                            loadXRPEditor(
                                content,
                                fileType,
                                filename,
                                filePathData.xrpPath,
                                mewFileData.robotSessionId,
                            );
                        });
                }
            });

            AppMgr.getInstance().on(EventType.EVENT_MICROPYTHON_UPDATE, (versions) => {
                setDialogContent(
                    <UpdateDlg
                        updateCallback={handleMPUpdateCallback}
                        toggleDialog={toggleDialog}
                        isUpdateMP={true}
                        isUpdateLib={false}
                        mpVersion={JSON.parse(versions)}
                    />,
                );
                toggleDialog();
            });

            AppMgr.getInstance().on(EventType.EVENT_XRPLIB_UPDATE, (versions) => {
                setDialogContent(
                    <UpdateDlg
                        updateCallback={handleXRPLibUpdateCallback}
                        toggleDialog={toggleDialog}
                        isUpdateMP={false}
                        isUpdateLib={true}
                        xrpVersion={JSON.parse(versions)}
                    />,
                );
                toggleDialog();
            });

            AppMgr.getInstance().on(EventType.EVENT_MUST_UPDATE_MICROPYTHON, () => {
                window.alert('must update MP');
                //setDialogContent(<ChangeLogDlg closeDialog={toggleDialog}/>);
                //toggleDialog();
            });

            AppMgr.getInstance().on(EventType.EVENT_SHOWCHANGELOG, (changelog) => {
                if (changelog === Constants.SHOW_CHANGELOG) {
                    setDialogContent(<ChangeLogDlg closeDialog={toggleDialog} />);
                    toggleDialog();
                }
            });

            AppMgr.getInstance().on(EventType.EVENT_SHOWPROGRESS, (progress) => {
                if (progress === Constants.SHOW_PROGRESS) {
                    setDialogContent(<ProgressDlg title="saveToXRPTitle" />);
                    toggleDialog();
                    AppMgr.getInstance().on(EventType.EVENT_UPLOAD_DONE, () => {
                        toggleDialog();
                        AppMgr.getInstance().eventOff(EventType.EVENT_UPLOAD_DONE);
                        setDialogContent(<div />);
                    });
                }
            });

            AppMgr.getInstance().on(EventType.EVENT_ALERT, (message) => {
                setDialogContent(
                    <AlertDialog alertMessage={message} toggleDialog={toggleDialog} />,
                );
                toggleDialog();
            });

            AppMgr.getInstance().on(EventType.EVENT_GAMEPAD_STATUS, (status: string) => {
                if (status === Constants.CONNECTED) {
                    setGamepadConnected(true);
                } else if (status === Constants.DISCONNECTED) {
                    setGamepadConnected(false);
                }
            });

            AppMgr.getInstance().on(EventType.EVENT_LOGIN_STATUS, (status: string) => {
                if (status === LoginStatus.LOGGED_IN) {
                    setLogin(true);
                } else if (status === LoginStatus.LOGGED_OUT) {
                    setLogin(false);
                }
            });

            hasSubscribed = true;
        }
    });

    useEffect(() => {
        const handleRunChoiceMode = (state: string) => {
            setMultiRobotRunChoiceEnabled(state === 'on');
            setRunChoiceOpen(false);
        };

        setMultiRobotRunChoiceEnabled(AppMgr.getInstance().isMultiRobotRunChoiceEnabled());
        AppMgr.getInstance().on(EventType.EVENT_MULTI_ROBOT_RUN_CHOICE, handleRunChoiceMode);
        return () => {
            AppMgr.getInstance().eventOff(EventType.EVENT_MULTI_ROBOT_RUN_CHOICE, handleRunChoiceMode);
        };
    }, []);

    /**
     * toggleMoreDropdown - toggle the more dropdown menu when the mouse click outside the menu
     */
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            // Check if the click is outside the dropdown menu
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setMoreMenuOpen(false);
            }
        }

        // Add event listener when the component mounts
        document.addEventListener('mousedown', handleClickOutside);

        // Clean up the event listener when the component unmounts
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [dropdownRef]);

    useEffect(() => {
        if (!isRunChoiceOpen) return;
        function handleRunChoiceOutside(event: MouseEvent) {
            if (runChoiceRef.current && !runChoiceRef.current.contains(event.target as Node)) {
                setRunChoiceOpen(false);
            }
        }

        document.addEventListener('mousedown', handleRunChoiceOutside);
        return () => {
            document.removeEventListener('mousedown', handleRunChoiceOutside);
        };
    }, [isRunChoiceOpen]);

    if (loading) {
        return <div>Loading...</div>;
    }

    if (errors.length > 0) {
        return <div>Error: {errors.values.toString()}</div>;
    }

    /**
     * loadGoogleEditor - load the file content from Google Drive into the editor
     * @param filePathData
     * @param fileType
     * @param filename
     */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async function loadGoogleEditor(filePathData: NewFileData, fileType: FileType, filename: any) {
        await driveService.getFileContents(filePathData.gpath || '').then((fileContent) => {
            let content;
            if (fileType === FileType.BLOCKLY) {
                const lines: string[] | undefined = fileContent?.split('##XRPBLOCKS ');
                content = lines?.slice(-1)[0];
            } else {
                content = fileContent;
            }
            const loadContent = {
                name: filename,
                path: filePathData.path,
                content,
                robotSessionId: filePathData.robotSessionId,
            };
            AppMgr.getInstance().emit(EventType.EVENT_EDITOR_LOAD, JSON.stringify(loadContent));
        });
    }

    /**
     * loadXRPEditor - load the file content from XRP into the editor
     * @param content
     * @param fileType
     * @param filename
     * @param path
     */
    function loadXRPEditor(
        content: number[],
        fileType: FileType,
        filename: string,
        path: string,
        robotSessionId: string | null | undefined = AppMgr.getInstance().getActiveRobotSessionId(),
    ) {
        // if the file is a block files, extract the blockly JSON out of the comment ##XRPBLOCKS
        let bytes = content;
        if (fileType === FileType.BLOCKLY) {
            const data: string = new TextDecoder().decode(new Uint8Array(bytes));
            const lines: string[] = data.split('##XRPBLOCKS ');
            bytes = Array.from(new TextEncoder().encode(lines.slice(-1)[0]));
        }
        const text =
            typeof bytes === 'string' ? bytes : new TextDecoder().decode(new Uint8Array(bytes));
        // set the content in the editor
        const loadContent = { name: filename, path: path, content: text, robotSessionId };
        AppMgr.getInstance().emit(EventType.EVENT_EDITOR_LOAD, JSON.stringify(loadContent));
    }

    /**
     * handleMPUpdateCallback - handle the MicroPython update callback
     */
    function handleMPUpdateCallback() {
        // ask the user to confirm the update and provide instructions to the user about the update
        const xrpDrive = CommandToXRPMgr.getInstance().getXRPDrive();
        setDialogContent(
            <ConfirmationDlg
                acceptCallback={handleMPUpdateConfirmed}
                toggleDialog={toggleDialog}
                confirmationMessage={t('update-mp-instructions', { drive: xrpDrive })}
            />,
        );
        toggleDialog();
    }

    /**
     * handleMPUpdateConfirmed - handle the MicroPython update confirmed
     * update is confirmed by the user, start the update process
     */
    async function handleMPUpdateConfirmed() {
        toggleDialog();
        // await CommandToXRPMgr.getInstance().updateMicroPython();
        let writable: FileSystemWritableFileStream;
        try {
            setDialogContent(<ProgressDlg title="mpUpdateTitle" />);
            toggleDialog();
            await CommandToXRPMgr.getInstance().enterBootSelect();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const dirHandle = await (window as any).showDirectoryPicker();
            // await CommandToXRPMgr.getInstance().updateMicroPython(dirHandle);
            const fileHandle = await dirHandle?.getFileHandle('firmware.uf2', { create: true });
            writable = await fileHandle!.createWritable();
            const firmwareFilename = CommandToXRPMgr.getInstance().getFirmwareFilename();
            AppMgr.getInstance().emit(EventType.EVENT_PROGRESS, '10');
            const data = await (await fetch('micropython/' + firmwareFilename)).arrayBuffer();
            await writable.write(data);
            AppMgr.getInstance().emit(EventType.EVENT_PROGRESS, '100');
            await writable.close();
        } catch (err) {
            console.log('Firmware update error: ', err);
            setDialogContent(
                <AlertDialog
                    alertMessage={t('update-mp-error', { error: err })}
                    toggleDialog={toggleDialog}
                />,
            );
            toggleDialog();
        }
        setDialogContent(
            <AlertDialog alertMessage={t('update-mp-complete')} toggleDialog={toggleDialog} />,
        );
        toggleDialog();
    }

    /**
     * handleXRPLibUpdateCallback - handle the XRPLib update callback
     */
    async function handleXRPLibUpdateCallback() {
        // ask the user to confirm the update and provide instructions to the user about the update
        const xrpDrive = CommandToXRPMgr.getInstance().getXRPDrive();
        toggleDialog(); // close the update dialog first. Can't display a dialog on top of another dialog.
        setDialogContent(
            <ConfirmationDlg
                acceptCallback={handleXRPLibUpdateConfirmed}
                toggleDialog={toggleDialog}
                confirmationMessage={t('update-lib-instructions', { drive: xrpDrive })}
            />,
        );
    }

    /**
     * handleXRPLibUpdateConfirmed - handle the XRPLib update confirmed
     */
    async function handleXRPLibUpdateConfirmed() {
        toggleDialog();
        try {
            setDialogContent(<ProgressDlg title="xrpLibUpdateTitle" />);
            toggleDialog();
            await CommandToXRPMgr.getInstance().updateLibrary();
        } catch (err) {
            console.log('Library update error: ', err);
            setDialogContent(
                <AlertDialog
                    alertMessage={t('update-lib-error', { error: err })}
                    toggleDialog={toggleDialog}
                />,
            );
            toggleDialog();
        }
        toggleDialog();
        setDialogContent(
            <AlertDialog alertMessage={t('update-lib-complete')} toggleDialog={toggleDialog} />,
        );
        toggleDialog();
        await CommandToXRPMgr.getInstance().restartXRP();
    }

    /**
     * onNewFileSubmitted - get the form data and create a new file on the layout
     */
    async function onNewFileSubmitted(data: NewFileData) {
        toggleDialog();
        const tabId = CreateEditorTab(data, layoutref);
        setActiveTab(tabId);
        if (authService.isLogin) {
            // create the file in Google Drive
            const minetype = data.name.includes('.py')
                ? 'text/x-python'
                : data.name.includes('.blocks')
                  ? 'application/json'
                  : 'text/plain';
            const blob = new Blob([''], { type: minetype });
            await driveService
                .uploadFile(blob, data.name, minetype, data.parentId ?? undefined)
                .then((file) => {
                    console.log('New file created in Google Drive: ', file);
                    // update the file ID in the editor session
                    const editorMgr = EditorMgr.getInstance();
                    const searchParams: EdSearchParams = {
                        name: data.name,
                        path: data.path,
                    };
                    const session = editorMgr.getEditorSessionByName(searchParams);
                    if (session) {
                        session.gpath = file?.id;
                    }
                });
            await fireGoogleUserTree(getUsernameFromEmail(authService.userProfile.email) ?? '');
        } else if (isConnected) {
            // create the file in XRP
            await CommandToXRPMgr.getInstance()
                .uploadFile(data.path, '')
                .then(() => {
                    CommandToXRPMgr.getInstance().getOnBoardFSTree();
                });
        }
    }

    /**
     * NewFile - create either a new Python or Blockly file
     */
    function NewFile() {
        console.log(t('newFile'), layoutref);
        setDialogContent(
            <NewFileDlg submitCallback={onNewFileSubmitted} toggleDialog={toggleDialog} />,
        );
        toggleDialog();
    }

    /**
     * UploadFile - upload a file to XRP
     */
    function UploadFile() {
        console.log(t('uploadFile'));
        openFilePicker();
    }

    /**
     * ExportToPC - export the file to PC
     */
    function ExportToPC() {
        console.log(t('exportToPC'));
        const session = EditorMgr.getInstance().getEditorSession(activeTab);
        if (session) {
            if (authService.isLogin) {
                // download the file from Google Drive and save to PC
                driveService.getFileContents(session.gpath || '').then((fileContent) => {
                    FileSaver.saveAs(new Blob([fileContent || '']), session.name);
                });
            } else if (isConnected) {
                CommandToXRPMgr.getInstance()
                    .getFileContents(session.path)
                    .then((content) => {
                        const data: string = new TextDecoder().decode(new Uint8Array(content));
                        const blob = new Blob([data], { type: 'text/plain;charset=utf-8' });
                        FileSaver.saveAs(blob, session.name);
                    });
            }
        } else {
            setDialogContent(
                <AlertDialog alertMessage={t('no-activetab')} toggleDialog={toggleDialog} />,
            );
            toggleDialog();
        }
    }

    /**
     * SaveFile - Save file to XRP
     */
    function SaveFile() {
        console.log(t('saveFile'));
        if (EditorMgr.getInstance().hasEditorSession(activeTab)) {
            const session = EditorMgr.getInstance().getEditorSession(activeTab);
            AppMgr.getInstance().emit(EventType.EVENT_SAVE_EDITOR, '');
            if (session?.multiRobotSessionIds?.length) return;
            AppMgr.getInstance().on(EventType.EVENT_UPLOAD_DONE, () => {
                toggleDialog();
                AppMgr.getInstance().eventOff(EventType.EVENT_UPLOAD_DONE);
                setDialogContent(<div />);
                toggleDialog();
            });
        } else {
            setDialogContent(
                <AlertDialog alertMessage={t('no-activetab')} toggleDialog={toggleDialog} />,
            );
            toggleDialog();
        }
    }

    /**
     * hanleSaveFileAs
     * @param fileData
     */
    async function handleSaveFileAs(fileData: NewFileData) {
        // close the save as dialog first
        const editorMgr = EditorMgr.getInstance();
        const session = editorMgr.getEditorSession(activeTab);

        const RemoveAndSwitchTab = async (newFileData: NewFileData) => {
            editorMgr.RemoveEditorTab(activeTab);
            editorMgr.RemoveEditor(activeTab);
            const tabId = CreateEditorTab(newFileData, layoutref);
            setActiveTab(tabId);
            setDialogContent(<div />);
            if (authService.isLogin) {
                await loadGoogleEditor(newFileData, newFileData.filetype, newFileData.name);
            } else if (isConnected) {
                await CommandToXRPMgr.getInstance()
                    .getFileContents(newFileData.path)
                    .then(async (content) => {
                        loadXRPEditor(
                            content,
                            newFileData.filetype,
                            newFileData.name,
                            newFileData.path,
                        );
                    });
            }
            if (newFileData.filetype === FileType.BLOCKLY) {
                AppMgr.getInstance().emit(EventType.EVENT_SAVE_EDITOR, '');
            }
        };
        // close the save as dialog first
        toggleDialog();
        if (session) {
            if (isLogin) {
                // upload the file as new path and filename to Google Drive
                const minetype =
                    fileData.filetype === FileType.PYTHON
                        ? 'text/x-python'
                        : fileData.filetype === FileType.BLOCKLY
                          ? 'application/json'
                          : 'text/plain';
                const blob = new Blob([session.content || ''], { type: minetype });

                AppMgr.getInstance()
                    .driveService.uploadFile(blob, fileData.name, minetype, fileData.gparentId)
                    .then((file) => {
                        console.log(file);
                        const username = getUsernameFromEmail(
                            AppMgr.getInstance().authService.userProfile.email,
                        );
                        fireGoogleUserTree(username ?? '');
                        const newFileData: NewFileData = {
                            parentId: '',
                            path: fileData.path + '/' + fileData.name,
                            gpath: file?.id,
                            name: file?.name || '',
                            filetype: fileData.filetype,
                            content: session.content || '',
                        };
                        RemoveAndSwitchTab(newFileData);
                    });
            } else if (isConnected) {
                // upload the file as new file path and name to XRP
                AppMgr.getInstance().emit(EventType.EVENT_SHOWPROGRESS, Constants.SHOW_PROGRESS);
                const path = fileData.path + fileData.name;
                await CommandToXRPMgr.getInstance()
                    .uploadFile(path, session.content || '', true)
                    .then(async () => {
                        AppMgr.getInstance().emit(EventType.EVENT_UPLOAD_DONE, '');
                        const newFileData: NewFileData = {
                            parentId: '',
                            path: fileData.path + fileData.name,
                            name: fileData.name,
                            filetype: fileData.filetype,
                            content: session.content || '',
                        };
                        await CommandToXRPMgr.getInstance().getOnBoardFSTree();
                        RemoveAndSwitchTab(newFileData);
                    });
            }
        }
    }

    /**
     * SaveFileAs - save the current file as to the XRP
     */
    function SaveFileAs() {
        console.log(t('saveFileAs'));
        if (EditorMgr.getInstance().hasEditorSession(activeTab)) {
            setDialogContent(
                <FileSaveAsDialg saveCallback={handleSaveFileAs} toggleDialog={toggleDialog} />,
            );
            toggleDialog();
        } else {
            setDialogContent(
                <AlertDialog alertMessage={t('no-activetab')} toggleDialog={toggleDialog} />,
            );
            toggleDialog();
        }
    }

    /**
     * ViewPythonFile - view the Python file
     */
    function ViewPythonFile() {
        console.log('View Python File', activeTab);
        if (isOtherTab) {
            return;
        }
        const viewPythonHandler = (code: string) => {
            setDialogContent(
                <ViewPythonDlg
                    code={code}
                    toggleDlg={toggleDialog}
                    clearDlg={clearDialogContent}
                />,
            );
            toggleDialog();
            appMgr.eventOff(EventType.EVENT_GENPYTHON_DONE);
        };
        const appMgr = AppMgr.getInstance();
        // signal the editor to generate the python content in this editor session
        appMgr.on(EventType.EVENT_GENPYTHON_DONE, viewPythonHandler);
        appMgr.emit(EventType.EVENT_GENPYTHON, activeTab);
    }

    /**
     * BlocksToPythonCallback - setup the conversion of the current active Blocks program to Python program
     */
    const BlocksToPythonCallback = async () => {
        const appMgr = AppMgr.getInstance();
        const convertToPythonHandler = async (code: string) => {
            // remove the active tab and create a new python editor tab with the code
            const editorSession = EditorMgr.getInstance().getEditorSession(activeTab);
            if (editorSession) {
                const newFileData: NewFileData = {
                    parentId: editorSession.id,
                    path: editorSession?.path,
                    name: editorSession.name.split('.blocks')[0] + '.py',
                    gpath: editorSession.gpath,
                    gparentId: editorSession.gparentId,
                    filetype: FileType.PYTHON,
                    content: code,
                };

                if (authService.isLogin) {
                    // trash the file
                    await driveService.trashFile(newFileData.gpath ?? '').then(async () => {
                        const minetype = 'text/x-python';
                        const blob = new Blob([code], { type: minetype });
                        await driveService
                            .uploadFile(
                                blob,
                                newFileData.name,
                                minetype,
                                newFileData.gparentId ?? undefined,
                            )
                            .then(() => {
                                EditorMgr.getInstance().RemoveEditor(activeTab);
                                const tabId = CreateEditorTab(newFileData, layoutref);
                                setActiveTab(tabId);
                                const loadContent = {
                                    name: newFileData.name,
                                    path: newFileData.path,
                                    content: code,
                                };
                                AppMgr.getInstance().emit(
                                    EventType.EVENT_EDITOR_LOAD,
                                    JSON.stringify(loadContent),
                                );
                            });
                        await fireGoogleUserTree(
                            getUsernameFromEmail(authService.userProfile.email) ?? '',
                        );
                    });
                } else if (isConnected) {
                    // move the converted blockly file to /trash
                    await CommandToXRPMgr.getInstance().buildPath(Constants.TRASH_FOLDER); // ensure the trash folder exists
                    await CommandToXRPMgr.getInstance()
                        .renameFile(
                            editorSession.path,
                            Constants.TRASH_FOLDER + '/' + editorSession.name,
                        )
                        .then(async () => {
                            // save the file to python
                            const path = editorSession.path.split('.blocks')[0] + '.py';
                            await CommandToXRPMgr.getInstance()
                                .uploadFile(path, code)
                                .then(() => {
                                    EditorMgr.getInstance().RemoveEditor(activeTab);
                                    const tabId = CreateEditorTab(newFileData, layoutref);
                                    setActiveTab(tabId);
                                });
                            await CommandToXRPMgr.getInstance()
                                .getFileContents(path)
                                .then((content) => {
                                    loadXRPEditor(content, FileType.PYTHON, newFileData.name, path);
                                });
                            await CommandToXRPMgr.getInstance().getOnBoardFSTree();
                        });
                }
            }
            EditorMgr.getInstance().RemoveEditorTab(activeTab);
            appMgr.eventOff(EventType.EVENT_GENPYTHON_DONE);
        };

        // Check to see if there is a python file match the name of the blockly file to be converted
        const editorSession = EditorMgr.getInstance().getEditorSession(activeTab);
        if (editorSession) {
            if (isLogin) {
                // check if existing python file exist with the same name in the Google drive
                if (editorSession.gparentId) {
                    const foldername = await AppMgr.getInstance().driveService.getFolderName(
                        editorSession.gparentId,
                    );
                    const filename = editorSession.name.split('.blocks')[0] + '.py';
                    if (AppMgr.getInstance().IsFileExists(foldername || '', filename)) {
                        toggleDialog();
                        setDialogContent(
                            <AlertDialog
                                alertMessage={t('file-exists-on-python-convert', {
                                    filename: filename,
                                })}
                                toggleDialog={toggleDialog}
                            />,
                        );
                        toggleDialog();
                        return;
                    }
                }
            } else if (isConnected) {
                const folderpath = editorSession.path.split(`/${editorSession.name}`);
                const foldername =
                    folderpath[0] !== '/' ? folderpath[0].split('/').pop() : folderpath[0];
                console.log('foldername: ', foldername);

                // check if existing python file exist with the same name
                const filename = editorSession.name.split('.blocks')[0] + '.py';
                if (AppMgr.getInstance().IsFileExists(foldername || '', filename)) {
                    toggleDialog();
                    setDialogContent(
                        <AlertDialog
                            alertMessage={t('file-exists-on-python-convert', {
                                filename: filename,
                            })}
                            toggleDialog={toggleDialog}
                        />,
                    );
                    toggleDialog();
                    return;
                }
            }
        }

        // signal the editor to generate the python content in this editor session
        appMgr.on(EventType.EVENT_GENPYTHON_DONE, convertToPythonHandler);
        appMgr.emit(EventType.EVENT_GENPYTHON, activeTab);
        toggleDialog();
    };

    /**
     * ConvertToPython - convert the current blockly file to Python
     */
    function ConvertToPython() {
        if (isOtherTab) {
            return;
        }
        if (!isConnected && !authService.isLogin) {
            setDialogContent(
                <AlertDialog alertMessage={t('XRP-not-connected')} toggleDialog={toggleDialog} />,
            );
            toggleDialog();
            return;
        }
        setDialogContent(
            <ConfirmationDlg
                acceptCallback={BlocksToPythonCallback}
                toggleDialog={toggleDialog}
                confirmationMessage={t('convert-to-python-desc')}
            />,
        );
        toggleDialog();
    }

    /**
     * FontPlusPlus - increase font in the current window
     */
    function FontPlusPlus() {
        console.log(t('increaseFont'));
        if (isOtherTab) {
            return;
        }
        AppMgr.getInstance().emit(EventType.EVENT_FONTCHANGE, FontSize.INCREASE);
    }

    /**
     * FontMinus - decrease font in the current window
     */
    function FontMinus() {
        console.log(t('decreaseFont'));
        if (isOtherTab) {
            return;
        }
        AppMgr.getInstance().emit(EventType.EVENT_FONTCHANGE, FontSize.DESCREASE);
    }

    /**
     * viewDashboard - view the dashboard
     */
    function viewDashboard() {
        console.log(t('dashboard'));
        // check if the dashboard tab is already open
        if (EditorMgr.getInstance().hasEditorSession(Constants.DASHBOARD_TAB_ID)) {
            const layoutModel = EditorMgr.getInstance().getLayoutModel();
            layoutModel?.doAction(Actions.selectTab(Constants.DASHBOARD_TAB_ID));
            return;
        }
        const tabInfo: IJsonTabNode = {
            component: 'dashboard',
            name: t('dashboard'),
            id: Constants.DASHBOARD_TAB_ID,
            helpText: t('dashboard'),
        };
        layoutref!.current?.addTabToTabSet(Constants.EDITOR_TABSET_ID, tabInfo);
        EditorMgr.getInstance().AddEditor({
            id: Constants.DASHBOARD_TAB_ID,
            name: t('dashboard'),
            type: EditorType.OTHER,
            path: '',
            gpath: '',
            isSubscribed: false,
            fontsize: Constants.DEFAULT_FONTSIZE,
            content: undefined,
            lastUpdated: undefined,
            isModified: false,
        });
        setIsOtherTab(true);
        setActiveTab('Dashboard');
    }

    /**
     * openAIChat - open the AI chat
     */
    function openAIChat() {
        console.log('Opening AI Chat');
        if (EditorMgr.getInstance().hasEditorSession(Constants.AI_CHAT_TAB_ID)) {
            const layoutModel = EditorMgr.getInstance().getLayoutModel();
            layoutModel?.doAction(Actions.selectTab(Constants.AI_CHAT_TAB_ID));
            setActiveTab(t('ai-chat'));
            return;
        }
        const tabInfo: IJsonTabNode = {
            component: 'aichat',
            name: 'ai-chat',
            id: Constants.AI_CHAT_TAB_ID,
            helpText: t('ai-chat-help'),
        };
        layoutref!.current?.addTabToTabSet(Constants.EDITOR_TABSET_ID, tabInfo);
        EditorMgr.getInstance().AddEditor({
            id: Constants.AI_CHAT_TAB_ID,
            name: t('ai-chat'),
            type: EditorType.OTHER,
            path: '',
            gpath: '',
            isSubscribed: false,
            fontsize: Constants.DEFAULT_FONTSIZE,
            content: undefined,
            lastUpdated: undefined,
            isModified: false,
        });
        setIsOtherTab(true);
        setActiveTab(t('ai-chat'));
    }

    /**
     * onConnectionSelected - process seected connection
     * @param connType
     */
    function onConnectionSelected(connType: ConnectionType) {
        const appMgr: AppMgr = AppMgr.getInstance();
        if (connType === ConnectionType.USB) {
            appMgr.emit(EventType.EVENT_CONNECTION, ConnectionCMD.CONNECT_USB);
            toggleDialog();
        } else if (connType === ConnectionType.BLUETOOTH) {
            appMgr.emit(EventType.EVENT_CONNECTION, ConnectionCMD.CONNECT_BLUETOOTH);
            toggleDialog();
        }
    }

    /**
     * onConnectClicked
     */
    function onConnectBtnClicked() {
        console.log('onConnectBtnClicked');
        setDialogContent(<ConnectionDlg callback={onConnectionSelected} />);
        toggleDialog();
    }

    /**
     * boadcastRunningState - broadcast the running state to the app manager
     * @param running
     */
    function broadcastRunningState(running: boolean) {
        AppMgr.getInstance().markActiveRobotRuntimeState(running ? 'running' : 'idle');
        AppMgr.getInstance().emit(EventType.EVENT_ISRUNNING, running ? 'running' : 'stopped');
    }

    /**
     * onRunBtnClicked
     */
    async function onRunBtnClicked() {
        console.log('onRunBtnClicked');
        const shouldShowRunChoice = AppMgr.getInstance().isMultiRobotRunChoiceEnabled();
        if (!isRunning && shouldShowRunChoice) {
            const rect = runChoiceRef.current?.getBoundingClientRect();
            if (rect) {
                setRunChoicePosition({
                    top: rect.bottom + 8,
                    right: Math.max(8, window.innerWidth - rect.right),
                });
            }
            setMultiRobotRunChoiceEnabled(true);
            setRunChoiceOpen((open) => !open);
            return;
        }

        setMultiRobotRunChoiceEnabled(shouldShowRunChoice);
        await runFromRunButton('default');
    }

    function openSomeRobotRunDialog() {
        const connectedRobots = AppMgr.getInstance().getConnectedIDERobots();
        if (connectedRobots.length < 1) {
            setDialogContent(
                <AlertDialog
                    alertMessage="Connect at least one XRP in Multi-Agent Lab before choosing selected XRPs."
                    toggleDialog={toggleDialog}
                />,
            );
            toggleDialog();
            return;
        }

        setSomeRobotRunTargets(connectedRobots);
        setSelectedSomeRobotSessionIds(connectedRobots.map((robot) => robot.sessionId));
        setRunChoiceOpen(false);
        setSomeRobotRunDialogOpen(true);
    }

    function closeSomeRobotRunDialog() {
        setSomeRobotRunDialogOpen(false);
    }

    function toggleSomeRobotRunTarget(sessionId: string) {
        setSelectedSomeRobotSessionIds((current) => {
            if (current.includes(sessionId)) {
                return current.filter((id) => id !== sessionId);
            }
            return [...current, sessionId];
        });
    }

    async function runProgramOnSelectedRobotSessions(
        sessionIds: string[],
        selectedSession: EditorSession,
    ) {
        const uniqueSessionIds = Array.from(new Set(sessionIds));
        if (uniqueSessionIds.length < 1) {
            setDialogContent(
                <AlertDialog
                    alertMessage="Select at least one XRP before running this program."
                    toggleDialog={toggleDialog}
                />,
            );
            toggleDialog();
            return;
        }

        setRunning(true);
        multiRunSessionIdsRef.current = uniqueSessionIds;
        try {
            await AppMgr.getInstance().runProgramOnRobots(
                uniqueSessionIds,
                selectedSession.path,
                selectedSession.content ?? '',
            );
            selectedSession.isModified = false;
            EditorMgr.getInstance().SaveToLocalStorage(
                selectedSession,
                selectedSession.content ?? '',
            );
        } catch (error) {
            setDialogContent(
                <AlertDialog
                    alertMessage={error instanceof Error ? error.message : String(error)}
                    toggleDialog={toggleDialog}
                />,
            );
            if (!dialogRef.current?.open) dialogRef.current?.showModal();
        } finally {
            multiRunSessionIdsRef.current = [];
            syncActiveRunningState();
            setIsStopping(false);
        }
    }

    async function runInSomeSelectedRobots() {
        const selectedSession = EditorMgr.getInstance().getEditorSession(activeTab);
        syncBlocklySessionContent(selectedSession);
        if (!selectedSession) {
            setSomeRobotRunDialogOpen(false);
            setDialogContent(
                <AlertDialog alertMessage={t('no-editor-run')} toggleDialog={toggleDialog} />,
            );
            toggleDialog();
            return;
        }

        setSomeRobotRunDialogOpen(false);
        await runProgramOnSelectedRobotSessions(selectedSomeRobotSessionIds, selectedSession);
    }

    async function runFromRunButton(runTarget: RunTarget) {
        setRunChoiceOpen(false);

        const resetRunButtonStates = () => {
            AppMgr.getInstance().on(EventType.EVENT_PROGRAM_EXECUTED, () => {
                if (stoppingRef.current === true) {
                    toggleDialog();
                }
                setRunning(false);
                setIsStopping(false);
                broadcastRunningState(false);
                AppMgr.getInstance().eventOff(EventType.EVENT_PROGRAM_EXECUTED);
            });
        };

        if (!isRunning) {
            if (!isConnected) {
                setDialogContent(
                    <AlertDialog
                        alertMessage={t('XRP-not-connected')}
                        toggleDialog={toggleDialog}
                    />,
                );
                toggleDialog();
                return;
            }

            // make sure this is not the dashboard tab or AI chat tab
            const hasEditorSession = EditorMgr.getInstance().hasEditorSession(activeTab);
            if (!hasEditorSession) {
                setDialogContent(
                    <AlertDialog alertMessage={t('no-editor-run')} toggleDialog={toggleDialog} />,
                );
                toggleDialog();
                return;
            }

            const selectedSession = EditorMgr.getInstance().getEditorSession(activeTab);
            syncBlocklySessionContent(selectedSession);
            const runAllConnected = runTarget === 'all';
            const forceThisRobot = runTarget === 'this';
            if (
                selectedSession &&
                runTarget === 'default' &&
                !EditorMgr.getInstance().targetsActiveRobot(selectedSession)
            ) {
                setDialogContent(
                    <AlertDialog
                        alertMessage="This tab belongs to another XRP. Select that robot in Multi-Agent Lab before running it."
                        toggleDialog={toggleDialog}
                    />,
                );
                toggleDialog();
                return;
            }

            if (runAllConnected && selectedSession) {
                const connectedRobots = AppMgr.getInstance().getConnectedIDERobots();
                const sessionIds = connectedRobots.map((robot) => robot.sessionId);
                if (sessionIds.length < 2) {
                    setDialogContent(
                        <AlertDialog
                            alertMessage="Connect at least two XRPs in Multi-Agent Lab before running in all XRPs."
                            toggleDialog={toggleDialog}
                        />,
                    );
                    toggleDialog();
                    return;
                }

                await runProgramOnSelectedRobotSessions(sessionIds, selectedSession);
                return;
            }

            if (selectedSession?.multiRobotSessionIds?.length && !forceThisRobot) {
                const sessionIds = selectedSession.multiRobotSessionIds;
                setRunning(true);
                multiRunSessionIdsRef.current = sessionIds;
                try {
                    await AppMgr.getInstance().runProgramOnRobots(
                        sessionIds,
                        selectedSession.path,
                        selectedSession.content ?? '',
                    );
                    selectedSession.isModified = false;
                    EditorMgr.getInstance().SaveToLocalStorage(
                        selectedSession,
                        selectedSession.content ?? '',
                    );
                } catch (error) {
                    setDialogContent(
                        <AlertDialog
                            alertMessage={error instanceof Error ? error.message : String(error)}
                            toggleDialog={toggleDialog}
                        />,
                    );
                    if (!dialogRef.current?.open) dialogRef.current?.showModal();
                } finally {
                    multiRunSessionIdsRef.current = [];
                    syncActiveRunningState();
                    setIsStopping(false);
                }
                return;
            }

            const requestedRobotSessionId = AppMgr.getInstance().getActiveRobotSessionId();
            setRunning(true);
            if (requestedRobotSessionId) {
                AppMgr.getInstance().markRobotRuntimeState(requestedRobotSessionId, 'starting');
            } else {
                broadcastRunningState(true);
            }

            // Check battery voltage && version
            const legacyCommands = CommandToXRPMgr.getInstance();
            const preflightPromise = requestedRobotSessionId
                ? AppMgr.getInstance().getRobotRunPreflight(requestedRobotSessionId)
                : legacyCommands.batteryVoltage().then((voltage) => ({
                    voltage,
                    isNanoXRP: legacyCommands.isNanoXRP(),
                    xrpDrive: legacyCommands.getXRPDrive(),
                    transport: AppMgr.getInstance().getConnectionType() === ConnectionType.BLUETOOTH
                        ? 'bluetooth' as const
                        : 'usb' as const,
                }));
            await preflightPromise
                .then((preflight) => {
                    const beginExecution = async () => {
                        try {
                            const session: EditorSession | undefined = selectedSession;
                            if (session) {
                                if (requestedRobotSessionId) {
                                    try {
                                        await AppMgr.getInstance().runProgramOnRobots(
                                            [requestedRobotSessionId],
                                            session.path,
                                            session.content ?? '',
                                        );
                                        session.isModified = false;
                                        EditorMgr.getInstance().SaveToLocalStorage(
                                            session,
                                            session.content ?? '',
                                        );
                                    } finally {
                                        syncActiveRunningState();
                                    }
                                    return;
                                }

                                CommandToXRPMgr.assertSessionProgramPath(session.path);
                                await EditorMgr.getInstance().saveAllUnsavedEditors(activeTab);

                                const commands = CommandToXRPMgr.getInstance();
                                if (isLogin && session.gpath) {
                                    await EditorMgr.getInstance().saveAllFilesInGoogleDriveToXRP(session.name);
                                    const content = await AppMgr.getInstance().driveService.getFileContents(session.gpath);
                                    await commands.uploadFile(session.path, content || '', true);
                                }

                                resetRunButtonStates();
                                await commands.runProgram(session.path);
                            }
                        } catch (err) {
                            console.log(err);
                            if (requestedRobotSessionId) {
                                AppMgr.getInstance().markRobotRuntimeState(requestedRobotSessionId, 'idle');
                                syncActiveRunningState();
                            } else {
                                broadcastRunningState(false);
                            }
                            setDialogContent(
                                <AlertDialog
                                    alertMessage={err instanceof Error ? err.message : String(err)}
                                    toggleDialog={toggleDialog}
                                />,
                            );
                            if (!dialogRef.current?.open) dialogRef.current?.showModal();
                        }
                    };

                    const handlePowerSwitchOK = async () => {
                        if (
                            !requestedRobotSessionId ||
                            AppMgr.getInstance().getActiveRobotSessionId() === requestedRobotSessionId
                        ) {
                            setRunning(true);
                        }
                        toggleDialog();
                        void beginExecution();
                    };

                    const handlePowerSwitchCancel = () => {
                        if (requestedRobotSessionId) {
                            AppMgr.getInstance().markRobotRuntimeState(requestedRobotSessionId, 'idle');
                            syncActiveRunningState();
                        } else {
                            setRunning(false);
                            broadcastRunningState(false);
                        }
                        toggleDialog();
                    };
                    const handleBatteryBadClose = () => {
                        if (requestedRobotSessionId) {
                            AppMgr.getInstance().markRobotRuntimeState(requestedRobotSessionId, 'idle');
                            syncActiveRunningState();
                        } else {
                            setRunning(false);
                            broadcastRunningState(false);
                        }
                        toggleDialog();
                    };

                    if (preflight.transport === 'usb') {
                        if (preflight.voltage < 0.45 && !preflight.isNanoXRP) {
                            // display a confirmation message to ask the user to turn on the power switch
                            const powerswitchImage =
                                preflight.xrpDrive ===
                                Constants.XRP_PROCESSOR_BETA
                                    ? powerswitch_beta
                                    : powerswitch_standard;
                            setDialogContent(
                                <PowerSwitchAlert
                                    powerswitchImage={powerswitchImage}
                                    cancelCallback={handlePowerSwitchCancel}
                                    okayCallback={handlePowerSwitchOK}
                                />,
                            );
                            toggleDialog();
                        } else {
                            void beginExecution();
                        }
                    } else {
                        if (preflight.voltage < 0.45 && !preflight.isNanoXRP) {
                            // display a confirmation message to ask the user to turn on the power switch
                            //this one will only happen if they are using a power device plugged into the USB port and the power switch is off.
                            setDialogContent(
                                <PowerSwitchAlert
                                    cancelCallback={handlePowerSwitchCancel}
                                    okayCallback={handlePowerSwitchOK}
                                />,
                            );
                            toggleDialog();
                        } else if (preflight.voltage < (preflight.isNanoXRP ? 3.6 : 5.0)) {
                            setDialogContent(<BatteryBadDlg cancelCallback={handleBatteryBadClose} />);
                            toggleDialog();
                        } else {
                            void beginExecution();
                        }
                    }
                })
                .catch((error) => {
                    if (requestedRobotSessionId) {
                        AppMgr.getInstance().markRobotRuntimeState(requestedRobotSessionId, 'idle');
                        syncActiveRunningState();
                    } else {
                        setRunning(false);
                        broadcastRunningState(false);
                    }
                    setDialogContent(
                        <AlertDialog
                            alertMessage={error instanceof Error ? error.message : String(error)}
                            toggleDialog={toggleDialog}
                        />,
                    );
                    if (!dialogRef.current?.open) dialogRef.current?.showModal();
                });
        } else {
            if (multiRunSessionIdsRef.current.length > 0) {
                setIsStopping(true);
                setDialogContent(<BusyDialog title="Stopping programs on all XRPs" />);
                if (!dialogRef.current?.open) dialogRef.current?.showModal();
                try {
                    await AppMgr.getInstance().stopProgramsOnRobots(multiRunSessionIdsRef.current);
                } finally {
                    multiRunSessionIdsRef.current = [];
                    setRunning(false);
                    setIsStopping(false);
                    broadcastRunningState(false);
                    if (dialogRef.current?.open) dialogRef.current.close();
                }
                return;
            }
            setIsStopping(true);
            const activeRobotSessionId = AppMgr.getInstance().getActiveRobotSessionId();
            if (activeRobotSessionId && AppMgr.getInstance().getActiveRobotRuntimeState() !== 'idle') {
                void AppMgr.getInstance().stopProgramsOnRobots([activeRobotSessionId]).finally(() => {
                    setRunning(false);
                    setIsStopping(false);
                    broadcastRunningState(false);
                });
            } else {
                CommandToXRPMgr.getInstance().stopProgram();
            }
            setDialogContent(<BusyDialog title={t('stopRunningProgram')} />);
            toggleDialog();
        }
    }

    /**
     * onSettingsClicked - handle the setting button click event
     */
    function onSettingsClicked() {
        setMoreMenuOpen(false);
        setDialogContent(<SettingsDlg toggleDialog={toggleDialog} />);
        toggleDialog();
    }

    /**
     * onAiClicked - handle the AI button click event
     */
    function onAiClicked() {
        setMoreMenuOpen(false);
        openAIChat();
    }

    /**
     * onDashboardClicked - handle the Dashboard button click event
     */
    function onDashboardClicked() {
        setMoreMenuOpen(false);
        viewDashboard();
    }

    /**
     * onDriverClicked - handle the Driver button click event
     */
    function onDriverClicked() {
        setMoreMenuOpen(false);
        if (!isConnected || isLogin) {
            const message = isLogin ? t('driver-install-login') : t('XRP-not-connected');
            setDialogContent(<AlertDialog alertMessage={message} toggleDialog={toggleDialog} />);
            toggleDialog();
            return;
        }
        setDialogContent(<XRPDriverInstallDlg toggleDialog={toggleDialog} />);
        toggleDialog();
    }

    /**
     * ChangeLog
     */
    function ChangeLog() {
        setDialogContent(<ChangeLogDlg closeDialog={toggleDialog} />);
        toggleDialog();
    }

    /**
     * toggleMoreDropdown - toggle the more dropdown menu
     */
    function toggleMoreDropdown() {
        setMoreMenuOpen(!isMoreMenuOpen);
    }

    /**
     * clearDialogContent - toggle the dialog open/close state
     */
    function clearDialogContent() {
        setDialogContent(<div />);
    }

    /**
     * toggleDialog - toggle the dialog open and closed
     */
    function openDialog() {
        setDlgOpen(true);
        if (dialogRef.current && !dialogRef.current.open) {
            dialogRef.current.showModal();
        }
    }

    function closeDialog() {
        setDlgOpen(false);
        if (dialogRef.current?.open) {
            dialogRef.current.close();
        }
    }

    function toggleDialog() {
        if (dialogRef.current?.open) {
            setDialogContent(<div />);
            closeDialog();
        } else {
            openDialog();
        }
    }

    /**
     * onBackup - handle the Backup button click event
     */
    function onBackup() {
        toggleDialog();
        // display the restore dialog to show the backup files process
        setDialogContent(<BackupDlg toggleDialog={toggleDialog} />);
        toggleDialog();
    }

    /**
     * onRestore - handle the Restore button click event
     */
    function onRestore() {
        toggleDialog();
        setDialogContent(<RestoreDlg toggleDialog={toggleDialog} />);
        toggleDialog();
    }

    /**
     * onBackupRestoreClicked - handle the Backup/Restore button click event
     */
    function onBackupRestoreClicked() {
        setMoreMenuOpen(false);
        setDialogContent(
            <BackupRestoreDlg
                toggleDialog={toggleDialog}
                onBackup={onBackup}
                onRestore={onRestore}
            />,
        );
        toggleDialog();
    }

    const navItems: MenuDataItem[] = [
        {
            label: t('file'),
            children: [
                {
                    label: t('newFile'),
                    iconImage: fileadd,
                    clicked: NewFile,
                    isFile: true,
                },
                {
                    label: t('uploadFiles'),
                    iconImage: fileupload,
                    clicked: UploadFile,
                    isFile: true,
                },
                {
                    label: t('exportToPC'),
                    iconImage: fileexport,
                    clicked: ExportToPC,
                    isFile: true,
                },
                {
                    label: t('saveFile'),
                    iconImage: filesave,
                    clicked: SaveFile,
                    isFile: true,
                },
                {
                    label: t('saveFileAs'),
                    iconImage: filesaveas,
                    clicked: SaveFileAs,
                    isFile: true,
                },
            ],
        },
        {
            label: t('view'),
            children: [
                {
                    label: t('viewPythonFile'),
                    iconImage: python,
                    clicked: ViewPythonFile,
                    isView: true,
                },
                {
                    label: t('convertToPython'),
                    iconImage: convert,
                    clicked: ConvertToPython,
                    isView: true,
                },
            ],
            childrenExt: [
                {
                    label: t('increaseFont'),
                    iconImage: fontplus,
                    clicked: FontPlusPlus,
                    isView: true,
                },
                {
                    label: t('decreaseFont'),
                    iconImage: fontminus,
                    clicked: FontMinus,
                    isView: true,
                },
            ],
        },
        {
            label: t('help'),
            children: [
                {
                    label: t('userGuide'),
                    iconImage: userguide,
                    link: 'https://xrpusersguide.readthedocs.io/en/latest/course/introduction.html',
                },
                {
                    label: t('apiReference'),
                    iconImage: apilink,
                    link: 'https://open-stem.github.io/XRP_MicroPython/',
                },
                {
                    label: t('curriculum'),
                    iconImage: curriculum,
                    link: 'https://introtoroboticsv2.readthedocs.io/en/latest/',
                },
                {
                    label: t('userHelpForum'),
                    iconImage: forum,
                    link: 'https://xrp.discourse.group/',
                },
                {
                    label: t('changeLog'),
                    iconImage: changelog,
                    clicked: ChangeLog,
                },
            ],
        },
    ];

    const moreMenu: MenuDataItem[] = [
        {
            label: t('ai-chat'),
            iconImage: chatbot,
            clicked: onAiClicked,
        },
        {
            label: t('dashboard'),
            iconImage: dashboard,
            clicked: onDashboardClicked,
        },
        {
            label: t('drivers'),
            iconImage: drivers,
            clicked: onDriverClicked,
        },
        {
            label: t('backup-restore.title'),
            iconImage: backup_restore,
            clicked: onBackupRestoreClicked,
        },
        {
            label: t('settings'),
            iconImage: settings,
            clicked: onSettingsClicked,
        },
    ];

    return (
        <div className="flex items-center justify-between p-1 px-5 text-shark-100 shadow-md">
            <div className="flex flex-row gap-4 transition-all">
                {/** Logo */}
                <img src={logo} alt="logo" width="100" height="50" />
                {navItems.map((item, index) => (
                    <div key={index} className="group relative transition-all">
                        <p className="ml-2 mt-4 flex cursor-pointer text-matisse-100 group-hover:bg-curious-blue-700 dark:group-hover:bg-mountain-mist-950">
                            <span>{item.label}</span>
                            {item.children && (
                                <TiArrowSortedDown className="mt-1 rotate-180 transition-all group-hover:rotate-0" />
                            )}
                        </p>
                        {item.children && (
                            <div className="absolute left-2 top-[52] z-[100] mx-auto hidden flex-col bg-curious-blue-700 py-3 shadow-md transition-all group-hover:flex dark:bg-mountain-mist-950 dark:group-hover:bg-mountain-mist-950">
                                <ul id="pythonId" className="flex cursor-pointer flex-col">
                                    {item.children.map((child, ci) => (
                                        <li
                                            key={ci}
                                            className={`text-neutral-200 py-1 pl-4 pr-10 hover:bg-matisse-400 dark:hover:bg-shark-500 ${child.isFile && !isConnected && !isLogin ? 'pointer-events-none' : 'pointer-events-auto'} ${child.isView && !isBlockly ? 'hidden' : 'visible'}`}
                                            onClick={child.clicked}
                                        >
                                            <MenuItem
                                                isConnected={(isConnected || isLogin) && !isRunning}
                                                isOther={isOtherTab}
                                                item={child}
                                            />
                                        </li>
                                    ))}
                                </ul>
                                {item.childrenExt && (
                                    <ul
                                        id="blockId"
                                        className={`${isBlockly ? 'hidden' : 'visible'} cursor-pointer flex-col`}
                                    >
                                        {item.childrenExt?.map((child, ci) => (
                                            <li
                                                key={ci}
                                                className="text-neutral-200 py-1 pl-4 pr-10 hover:bg-matisse-400 dark:hover:bg-shark-500"
                                                onClick={child.clicked}
                                            >
                                                <MenuItem
                                                    isConnected={isConnected && !isRunning}
                                                    isOther={isOtherTab}
                                                    item={child}
                                                />
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        )}
                    </div>
                ))}
                {/* place the joystick icon here after the menu*/}
                <img
                    className={`mt-1 ${isGamepadConnected ? 'visible' : 'hidden'}`}
                    src={gamepad}
                    alt="game pad"
                    width={40}
                    height={30}
                />
            </div>
            {/** platform infor and connect button*/}
            <div className="flex flex-row items-center gap-4">
                <div className="flex flex-col items-center text-sm text-shark-300">
                    {xprID && <span>{`XRP-${xprID['XRPID']}`}</span>}
                </div>
                <button
                    id="connectBtn"
                    className={`text-neutral-900 flex h-full w-[200] items-center justify-center gap-2 rounded-3xl bg-shark-200 px-4 py-2 text-matisse-900 hover:bg-curious-blue-300 dark:bg-shark-600 dark:text-shark-100 dark:hover:bg-shark-500 ${isConnected ? 'hidden' : ''}`}
                    onClick={onConnectBtnClicked}
                >
                    <svg width="20" height="20" viewBox="0 0 20 20">
                        <polygon points="11 4 12 4 12 8 16 8 16 9 11 9"></polygon>
                        <polygon points="4 11 9 11 9 16 8 16 8 12 4 12"></polygon>
                        <path fill="none" stroke="#000" strokeWidth="1.1" d="M12,8 L18,2"></path>
                        <path fill="none" stroke="#000" strokeWidth="1.1" d="M2,18 L8,12"></path>
                    </svg>
                    <span>{t('connectXRP')}</span>
                </button>
                <div ref={runChoiceRef} className={`relative ${isConnected ? 'block' : 'hidden'}`}>
                    {isRunChoiceOpen && !isRunning && (
                        <div
                            className="fixed z-[1000] w-48 rounded-xl border border-white/70 bg-black p-2 text-xs text-white shadow-[0_0_24px_rgba(0,0,0,0.45)]"
                            style={{ top: runChoicePosition.top, right: runChoicePosition.right }}
                        >
                            <button
                                type="button"
                                className="mb-2 flex w-full items-center justify-center gap-2 rounded-lg border border-green-300 bg-green-600 px-3 py-2 font-bold text-white transition hover:bg-green-500"
                                onClick={() => void runFromRunButton('this')}
                            >
                                <IoPlaySharp />
                                <span>Run in this XRP</span>
                            </button>
                            <button
                                type="button"
                                className="flex w-full items-center justify-center gap-2 rounded-lg border border-purple-300 bg-purple-700 px-3 py-2 font-bold text-white transition hover:bg-purple-600"
                                onClick={() => void runFromRunButton('all')}
                            >
                                <IoPlaySharp />
                                <span>Run in all XRPs</span>
                            </button>
                            <button
                                type="button"
                                className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-fuchsia-300 bg-fuchsia-800 px-3 py-2 font-bold text-white transition hover:bg-fuchsia-700"
                                onClick={openSomeRobotRunDialog}
                            >
                                <IoPlaySharp />
                                <span>Run in some XRPs</span>
                            </button>
                        </div>
                    )}
                    <button
                        id="runBtn"
                        className={`text-white h-full w-[120] items-center justify-center rounded-3xl px-4 py-2 ${isMultiRobotMode ? (isRunning ? 'bg-purple-900' : 'bg-purple-700') : isRunning ? 'bg-cinnabar-600' : 'bg-chateau-green-500'} flex`}
                        onClick={onRunBtnClicked}
                        disabled={isStopping}
                    >
                        {isRunning ? (
                            <>
                                <span>{t('stop')}</span>
                                <IoStop />
                            </>
                        ) : (
                            <>
                                <span>{isMultiRobotMode ? 'Run all' : t('run')}</span>
                                <IoPlaySharp />
                            </>
                        )}
                    </button>
                </div>
                <div ref={dropdownRef} className="group relative transition-all">
                    <button
                        id="settingsId"
                        onClick={toggleMoreDropdown}
                        className={`flex flex-row rounded-3xl p-1 ${isMoreMenuOpen ? 'bg-curious-blue-400 dark:bg-mountain-mist-800' : 'bg-curious-blue-700 dark:bg-mountain-mist-950'}`}
                    >
                        <MdMoreVert size={'1.5em'} />
                    </button>
                    {isMoreMenuOpen && (
                        <div className="absolute right-0 top-11 z-[100] mx-auto flex w-48 flex-col bg-curious-blue-700 py-3 shadow-md transition-all dark:bg-mountain-mist-950 dark:group-hover:bg-mountain-mist-950">
                            <ul id="pythonId" className="flex cursor-pointer flex-col">
                                {moreMenu.map(
                                    (item, ci) =>
                                        // hide ai chat menu item in production
                                        item.label !== t('ai-chat') && (
                                            <li
                                                key={ci}
                                                className={`text-neutral-200 py-1 pl-4 pr-10 hover:bg-matisse-400 dark:hover:bg-shark-500`}
                                                onClick={item.clicked}
                                            >
                                                <MenuItem
                                                    isConnected={isConnected && !isRunning}
                                                    isOther={false}
                                                    item={item}
                                                />
                                            </li>
                                        ),
                                )}
                            </ul>
                        </div>
                    )}
                </div>
            </div>
            {isSomeRobotRunDialogOpen && (
                <div
                    className="fixed inset-0 z-[1000] flex items-center justify-center bg-mountain-mist-950 px-4"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeSomeRobotRunDialog();
                        }
                    }}
                >
                    <div className="flex w-[min(92vw,760px)] flex-col gap-4 rounded-xl border border-purple-300 bg-black p-5 text-white shadow-[0_0_32px_rgba(126,34,206,0.28)]">
                        <header className="flex items-center justify-between border-b border-purple-300/50 pb-3">
                            <div>
                                <h2 className="text-lg font-bold text-purple-100">Run in some XRPs</h2>
                                <p className="mt-1 text-xs text-mountain-mist-300">
                                    Choose which connected robots should run the current program.
                                </p>
                            </div>
                            <button
                                type="button"
                                className="rounded-lg border border-white/40 px-3 py-1 text-sm font-bold text-white transition hover:border-white hover:bg-white/10"
                                onClick={closeSomeRobotRunDialog}
                            >
                                X
                            </button>
                        </header>

                        <div className="flex gap-3 overflow-x-auto pb-2">
                            {someRobotRunTargets.map((robot) => {
                                const isSelected = selectedSomeRobotSessionIds.includes(robot.sessionId);
                                return (
                                    <div
                                        key={robot.sessionId}
                                        className={`flex min-w-40 flex-col items-center gap-3 rounded-xl border p-3 transition ${
                                            isSelected
                                                ? 'border-green-300 bg-green-950/40'
                                                : 'border-mountain-mist-600 bg-shark-950'
                                        }`}
                                    >
                                        <div className="w-full text-center text-sm font-bold text-white">
                                            Name: {robot.alias}
                                        </div>
                                        <div className="flex h-28 w-32 items-center justify-center rounded-lg bg-white/95 p-2">
                                            <img
                                                src={xrpRunSelector}
                                                alt={`${robot.alias} XRP`}
                                                className="max-h-full max-w-full object-contain"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            aria-pressed={isSelected}
                                            className={`w-full rounded-lg border px-3 py-2 text-sm font-bold transition ${
                                                isSelected
                                                    ? 'border-green-300 bg-green-600 text-white hover:bg-green-500'
                                                    : 'border-mountain-mist-500 bg-black text-mountain-mist-300 hover:border-white hover:text-white'
                                            }`}
                                            onClick={() => toggleSomeRobotRunTarget(robot.sessionId)}
                                        >
                                            {isSelected ? 'Active' : 'Inactive'}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>

                        <footer className="flex items-center justify-between border-t border-purple-300/50 pt-3">
                            <span className="text-xs text-mountain-mist-300">
                                {selectedSomeRobotSessionIds.length} selected
                            </span>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    className="rounded-lg border border-mountain-mist-500 px-4 py-2 text-sm font-bold text-white transition hover:border-white hover:bg-white/10"
                                    onClick={closeSomeRobotRunDialog}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    className="rounded-lg border border-purple-300 bg-purple-700 px-4 py-2 text-sm font-bold text-white transition hover:bg-purple-600 disabled:cursor-not-allowed disabled:opacity-50"
                                    disabled={selectedSomeRobotSessionIds.length < 1 || isRunning}
                                    onClick={() => void runInSomeSelectedRobots()}
                                >
                                    Run in selected XRPs
                                </button>
                            </div>
                        </footer>
                    </div>
                </div>
            )}
            {bluetoothFileProgress && (
                <aside className="fixed inset-0 z-50 m-auto h-fit w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-mountain-mist-500 bg-shark-950 p-3 text-white shadow-lg">
                    <p className="break-words text-sm font-semibold">Opening {bluetoothFileProgress.name}</p>
                    <progress
                        aria-label={`Opening ${bluetoothFileProgress.name}`}
                        max={100}
                        value={bluetoothFileProgress.percent}
                        className="mt-2 block h-2 w-full accent-purple-400"
                    />
                    <p role="status" className="mt-2 text-xs text-mountain-mist-200">
                        {bluetoothFileProgress.percent === undefined ? 'Reading from XRP…' :
                            bluetoothFileProgress.percent === 100 ? 'Verifying file…' :
                                `${bluetoothFileProgress.percent}% · About ${bluetoothFileProgress.remainingSeconds} s remaining`}
                    </p>
                </aside>
            )}
            <Dialog isOpen={isDlgOpen} toggleDialog={toggleDialog} ref={dialogRef}>
                {dialogContent}
            </Dialog>
            <BluetoothConnectionGameDialog />
            <BluetoothRepairDialog />
        </div>
    );
}

export default NavBar;

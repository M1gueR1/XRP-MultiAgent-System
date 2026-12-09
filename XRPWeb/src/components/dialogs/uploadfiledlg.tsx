import AppMgr, { EventType } from '@/managers/appmgr';
import { FileData, FolderItem } from '@/utils/types';
import { useEffect, useState } from 'react';
import FolderTree from '../folder-tree';
import DialogFooter from './dialog-footer';
import { useTranslation } from 'react-i18next';
import { Constants } from '@/utils/constants';
import { fireGoogleUserTree, getUsernameFromEmail } from '@/utils/google-utils';

type UploadFileDlgProps = {
    files: FileData[];
    toggleDialog: () => void;
};

function UploadFileDlg({ files, toggleDialog }: UploadFileDlgProps) {
    const { t } = useTranslation();
    const [folderItem, setFolderItem] = useState<FolderItem[] | null>(null);
    const [fileList, setFileList] = useState<FileData[] | null >(null);
    const [selectedFolder, setSelectedFolder] = useState<string>('');
    const [isConnected, setConnected] = useState(false);
    const [isLogin, setIsLogin] = useState(false);
    const [gFolderId, setGFolderId] = useState<string>('');
    const [sessionId, setSessionId] = useState<string | null>(null);

    /**
     * handleFileUpload - upload the selected files to the selected folder
     */
    const handleFileUpload = async () => {
        toggleDialog();
        if (!fileList) return;
        const app = AppMgr.getInstance();
        app.emit(EventType.EVENT_SHOWPROGRESS, Constants.SHOW_PROGRESS);
        try {
            const commands = isConnected && !isLogin ? app.getFileCommands(sessionId) : undefined;
            for (const file of fileList) {
                if (isLogin) {
                    const mimeType = file.name.endsWith('.py') ? 'text/x-python'
                        : file.name.endsWith('.blocks') ? 'application/json' : 'text/plain';
                    await app.driveService.uploadFile(new Blob([file.content], { type: mimeType }), file.name, mimeType, gFolderId);
                } else if (commands) {
                    await commands.uploadFile(selectedFolder + '/' + file.name, file.content, true);
                }
            }
            if (commands && app.getActiveRobotSessionId() === sessionId) await commands.getOnBoardFSTree();
            if (isLogin) fireGoogleUserTree(getUsernameFromEmail(app.authService.userProfile.email) ?? '');
        } catch (error) {
            app.emit(EventType.EVENT_UPLOAD_DONE, '');
            app.emit(EventType.EVENT_ALERT, error instanceof Error ? error.message : String(error));
            return;
        }
        app.emit(EventType.EVENT_UPLOAD_DONE, '');
    }

    /**
     * handleFolderSelection - callback function to handle the selected folder
     * @param selectedItem 
     */
    const handleFolderSelection = (selectedItem: FolderItem) => {
        const path = selectedItem.path === '/' ? `` : selectedItem.path;
        setSelectedFolder(path);
        setGFolderId(selectedItem.id);
    }

    useEffect(() => {
        setFileList(files);
        setFolderItem(AppMgr.getInstance().getFolderList());
        setConnected(AppMgr.getInstance().getConnection()?.isConnected() ?? false);
        setSessionId(AppMgr.getInstance().getActiveRobotSessionId());
        setIsLogin(AppMgr.getInstance().authService.isLogin);

    }, [files]);

    return (
        <div className="border rounded-md border-mountain-mist-700 dark:border-shark-500 dark:bg-shark-950 flex h-auto w-96 flex-col gap-2 p-8 shadow-md transition-all">
            <div className='flex flex-col items-center'>
                <h1 className="text-lg font-bold text-mountain-mist-700 dark:text-mountain-mist-300">{t('uploadFiles')}</h1>
            </div>
            <hr className="w-full border-mountain-mist-600 dark:border-mountain-mist-200" />
            <div className='h-48 w-full overflow-y-auto border border-shark-300 dark:border-shark-600'>
                <FolderTree treeData={JSON.stringify(folderItem)} theme="" onSelected={handleFolderSelection} />
            </div>
            <label className="text-mountain-mist-700 dark:text-mountain-mist-300">{t('destFolder')}: {selectedFolder}</label>
            <label className="text-mountain-mist-700 dark:text-mountain-mist-300">{t('filesToUpload')}: {fileList?.length}</label>
            <ul className='flex flex-col gap-2'>
                {fileList?.map((file) => (
                    <li key={file.name} className="text-mountain-mist-700 dark:text-mountain-mist-300 hover:text-neutral-100">
                        <span>{file.name}</span>
                    </li>
                ))}
            </ul>
            <hr className="w-full border-mountain-mist-600 dark:border-mountain-mist-200" />
            <DialogFooter btnCancelCallback={toggleDialog} btnAcceptLabel={t('upload')} btnAcceptCallback={handleFileUpload}/>
        </div>    
    )
}

export default UploadFileDlg;

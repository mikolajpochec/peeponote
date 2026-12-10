import { supportsFolderAccess } from '../fs'
import { toast } from '../store/toast'
import { useWorkspace } from '../store/workspace'

/** open a workspace kept in a folder on this computer; true when it's open */
export async function openFolder(): Promise<boolean> {
  if (!supportsFolderAccess) {
    toast.info("This browser can't open folders. Chrome and Edge on a computer can.")
    return false
  }
  try {
    return (await useWorkspace.getState().addFolderSpace()) === 'opened'
  } catch (e) {
    toast.fail('Could not open the folder', e)
    return false
  }
}

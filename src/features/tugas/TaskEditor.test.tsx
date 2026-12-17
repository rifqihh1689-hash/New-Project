import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { addTask } from '../../db/daily'
import { db } from '../../db/db'
import { loadRoles } from '../../db/structure'
import { resetDatabase } from '../../test/db-utils'
import { TaskEditor } from './TaskEditor'

beforeEach(resetDatabase)

describe('editor tugas: jam', () => {
  it('jam diketik angka lalu disimpan; jam yang salah menahan tombol Simpan', async () => {
    const task = await addTask({ title: 'Soal 40', date: '2026-12-16', roleId: '#role:ukmppd' })
    const roles = await loadRoles()
    const onClose = vi.fn()
    render(
      <ToastProvider>
        <TaskEditor task={task} roles={roles} onClose={onClose} />
      </ToastProvider>,
    )
    const until = screen.getByLabelText('Jam selesai')
    expect(until).toBeDisabled()
    const save = screen.getByRole('button', { name: 'Simpan' })

    fireEvent.change(screen.getByLabelText('Jam mulai'), { target: { value: '9.75' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Jam belum dikenali')
    expect(save).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Jam mulai'), { target: { value: '2000' } })
    fireEvent.change(until, { target: { value: '2045' } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(await db.tasks.get(task.id)).toMatchObject({ start: '20.00', end: '20.45' })
  })
})

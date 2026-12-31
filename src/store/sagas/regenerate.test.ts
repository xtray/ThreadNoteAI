import { configureStore } from '@reduxjs/toolkit';
import createSagaMiddleware from 'redux-saga';
import { expect, it, vi } from 'vitest';
import { callAIStream } from '../../utils/api';
import config from '../slices/configSlice';
import notes from '../slices/notesSlice';
import sessions, { loadSessions, regenerateMessage } from '../slices/sessionSlice';
import { aiSaga, bindAiSagaStore } from './aiSaga';

vi.mock('../../utils/api', () => ({ callAIStream: vi.fn() }));

it.each([
    ['b', 'r1'],
    ['b', 'r2'],
    ['a', 'r2'],
])('regenerates only tab %s when the latest round is %s', async (tab, latest) => {
    const middleware = createSagaMiddleware();
    const store = configureStore({
        reducer: { sessions, config, notes },
        middleware: defaults => defaults().concat(middleware),
    });
    bindAiSagaStore(store);
    const task = middleware.run(aiSaga);
    const stream = vi.mocked(callAIStream).mockClear().mockImplementation(async (id, _, __, emit) => {
        emit('new ' + id);
        return 'new ' + id;
    });
    const rounds = latest === 'r1' ? ['r1'] : ['r1', 'r2'];
    store.dispatch(loadSessions({
        main: {
            id: 'main', parentId: null, anchorText: null, anchorMessageId: null,
            modelId: 'a', isLoading: false,
            messages: rounds.flatMap(roundId => [
                { id: 'u' + roundId, role: 'user' as const, content: 'Question', timestamp: 1 },
                { id: roundId, role: 'assistant' as const, modelId: 'a', roundId, content: 'old a', timestamp: 2 },
            ]),
            multiModel: {
                activeRoundId: latest, primaryModelId: 'a', lastUsedSelectedModelIds: ['a', 'b'],
                activeTabModelId: latest === 'r1' ? tab : 'a',
                roundActiveTabModelIds: { r1: tab, r2: 'a' },
                rounds: Object.fromEntries(rounds.map(id => [id, {
                    id, modelOrder: ['a', 'b'],
                    modelReplies: {
                        a: { content: 'old a', status: 'done' },
                        b: { content: 'old b', status: 'done' },
                    },
                }])),
            },
        },
    }));
    const session = () => store.getState().sessions.sessions.main;
    const expected = structuredClone(session());
    expected.multiModel!.rounds.r1.modelReplies[tab].content = 'new ' + tab;
    if (tab === 'a') expected.messages[1].content = 'new a';

    store.dispatch(regenerateMessage({ sessionId: 'main', messageId: 'r1' }));
    await vi.waitFor(() => expect(session().isLoading).toBe(false));
    task.cancel();
    expect(stream.mock.calls.map(([id]) => id)).toEqual([tab]);
    expect(stream.mock.calls[0][1]).toEqual([expected.messages[0]]);
    expect(session()).toEqual(expected);
});

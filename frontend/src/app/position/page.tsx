"use client";

import { useState, useEffect, useRef } from "react";
import { Box, Stack } from "@mui/material";
import type { Chess } from "chess.js";
import dynamic from "next/dynamic";
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import '@/styles/chessground-theme.css';
import useChesster from "@/hooks/useChesster";
import { useSession } from "@clerk/nextjs";
import Loader from "@/components/loading/Loader";
import Warning from "@/components/loading/SignUpWarning";
import Breadcrumbs from "@/components/Breadcrumbs";
import { useChatSessions } from "@/hooks/useChatSessions";

import type { EditorState } from "@/components/editor/BoardEditor";

// Dynamic imports — ssr:false prevents hydration mismatches from useLocalStorage
const AiChessboardPanel = dynamic(() => import("@/components/analysis/AiChessboard"), {
  ssr: false,
  loading: () => <div className="animate-pulse h-80 bg-gray-200 rounded-xl" />
});
const ChessterAnalysisView = dynamic(() => import("@/components/analysis/ChessterAnalysisView"), {
  ssr: false,
  loading: () => <div className="animate-pulse h-80 bg-gray-200 rounded-xl" />
});
const ChatSidebar = dynamic(() => import("@/components/ChatSidebar"), {
  ssr: false,
  loading: () => <div className="animate-pulse w-64 h-screen bg-gray-200 rounded-xl" />
});
const EditorControls = dynamic(() => import("@/components/editor/EditorControls"), {
  ssr: false,
  loading: () => <div className="animate-pulse h-60 bg-gray-200 rounded-xl" />
});

export default function PositionPage() {
  const session = useSession();

  // Client-side only flag
  const [mounted, setMounted] = useState(false);

  // Lazy initialization to avoid SSR issues with chess.js
  const [game, setGame] = useState<Chess | null>(null);
  const [fen, setFen] = useState('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');

  // Store Chess constructor after dynamic import
  const ChessConstructor = useRef<typeof Chess | null>(null);

  // Initialize chess on client only (dynamic import to avoid SSR issues)
  useEffect(() => {
    import('chess.js').then(({ Chess }) => {
      ChessConstructor.current = Chess;
      setGame(new Chess());
      setMounted(true);
    });
  }, []);

  // Ref to track if we're loading messages from session (prevent save loop)
  const isLoadingFromSession = useRef(false);

  // Editor mode state (lifted from AiChessboard for right-panel control)
  const [editorMode, setEditorMode] = useState(false);
  const [editorState, setEditorState] = useState<EditorState | null>(null);

  // Chat sidebar state
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Chat session management
  const {
    sessions,
    currentSessionId,
    currentSession,
    createNewSession,
    switchToSession,
    deleteSession,
    renameSession,
    updateSessionFen,
    addMessageToSession,
    updateSessionMessages,
  } = useChatSessions();

  const {
    setLlmAnalysisResult,
    stockfishAnalysisResult,
    setStockfishAnalysisResult,
    openingData,
    setOpeningData,
    llmLoading,
    stockfishLoading,
    openingLoading,
    legalMoves,
    handleFutureMoveLegalClick,
    moveSquares,
    setMoveSquares,
    chatMessages,
    setChatMessages,
    chatInput,
    setChatInput,
    chatLoading,
    isStreaming,
    sessionMode,
    lichessOpeningData,
    lichessOpeningLoading,
    setSessionMode,
    engineDepth,
    setEngineDepth,
    engineLines,
    setEngineLines,
    engine,
    fetchOpeningData,
    sendChatMessage,
    handleChatKeyPress,
    clearChatHistory,
    analyzeWithStockfish,
    formatEvaluation,
    formatPrincipalVariation,
    handleEngineLineClick,
    abortChatMessage,
    handleOpeningMoveClick,
    handleMoveClick,
    chessdbdata,
    loading,
    queueing,
    error,
    refetch,
    requestAnalysis,
    coachArrows,
  } = useChesster(fen);

  // Chat session handlers
  const handleNewChat = () => {
    if (!ChessConstructor.current) return;

    // Reset to starting position
    const startingFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const resetGame = new ChessConstructor.current();
    setGame(resetGame);
    setFen(startingFen);
    setLlmAnalysisResult(null);

    // Clear chat messages
    setChatMessages([]);

    // Create new session with starting position
    createNewSession(startingFen);
  };

  const handleSelectSession = (sessionId: string) => {
    switchToSession(sessionId);
  };

  // Sync board FEN with current session
  useEffect(() => {
    if (currentSession && currentSession.currentFen && currentSession.currentFen !== fen && ChessConstructor.current) {
      try {
        const sessionGame = new ChessConstructor.current();
        sessionGame.load(currentSession.currentFen);
        setGame(sessionGame);
        setFen(sessionGame.fen());
      } catch (error) {
        console.error('Invalid FEN in session, using default:', error);
        const defaultGame = new ChessConstructor.current();
        setGame(defaultGame);
        setFen(defaultGame.fen());
        updateSessionFen(defaultGame.fen());
      }
    }
  }, [currentSessionId, currentSession, fen, updateSessionFen]);

  // `/position?fen=…` (board editor, Puzzle Rush "Analyze"): open that position
  // in a fresh session so the session sync above doesn't swap it back out.
  const urlFenApplied = useRef(false);
  useEffect(() => {
    if (!mounted || urlFenApplied.current || !ChessConstructor.current) return;
    const urlFen = new URLSearchParams(window.location.search).get('fen');
    if (!urlFen) {
      urlFenApplied.current = true;
      return;
    }
    try {
      const urlGame = new ChessConstructor.current(urlFen);
      setGame(urlGame);
      setFen(urlGame.fen());
      // Sessions may not be ready yet (empty id) — retry once they are.
      urlFenApplied.current = createNewSession(urlGame.fen()) !== '';
    } catch {
      urlFenApplied.current = true;
    }
  }, [mounted, createNewSession]);

  // Load chat messages from current session when session changes
  useEffect(() => {
    if (currentSession) {
      isLoadingFromSession.current = true;
      setChatMessages(currentSession.messages || []);
      // Reset flag after a short delay
      setTimeout(() => {
        isLoadingFromSession.current = false;
      }, 100);
    } else if (chatMessages.length > 0) {
      setChatMessages([]);
    }
  }, [currentSessionId]);

  // Save chat messages to current session when they change (with debounce)
  useEffect(() => {
    // Don't save if we're currently loading from session
    if (isLoadingFromSession.current) {
      return;
    }

    if (currentSessionId && chatMessages.length > 0) {
      const timeoutId = setTimeout(() => {
        updateSessionMessages(currentSessionId, chatMessages);
      }, 300);

      return () => clearTimeout(timeoutId);
    }
  }, [chatMessages, currentSessionId, updateSessionMessages]);

  // Update session FEN when board changes (with debounce)
  useEffect(() => {
    if (currentSessionId && fen) {
      const timeoutId = setTimeout(() => {
        updateSessionFen(fen);
      }, 300);

      return () => clearTimeout(timeoutId);
    }
  }, [fen, currentSessionId, updateSessionFen]);

  // Handler for loading a game from scoresheet scanner
  const handleGameLoaded = (pgn: string, fenString: string) => {
    if (!ChessConstructor.current) return;

    try {
      const newGame = new ChessConstructor.current();
      newGame.loadPgn(pgn);
      setGame(newGame);
      setFen(newGame.fen());
    } catch (error) {
      console.error('Failed to load game from PGN:', error);
    }
  };

  if (!session.isLoaded || !mounted || !game) {
    return <Loader />;
  }

  if (!session.isSignedIn) {
    return <Warning />;
  }

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        backgroundColor: 'var(--surface-page)',
        minHeight: "100vh",
        position: "relative",
      }}
    >
      <Box sx={{ px: { xs: 1, sm: 2 }, pt: 1 }}><Breadcrumbs /></Box>
      {/* Below lg the chat list is a drawer behind a button above the board;
          from lg it is a column (a rail while empty or collapsed). */}
      <Box sx={{ display: "flex", flexDirection: { xs: "column", lg: "row" }, flex: 1, position: "relative" }}>
      {/* Chat Sidebar */}
      <Box
        sx={{
          flexShrink: 0,
          px: { xs: 1, sm: 2, md: 3, lg: 0 },
          pt: { xs: 1, lg: 0 },
        }}
      >
        <ChatSidebar
          sessions={sessions}
          currentSessionId={currentSessionId}
          onNewChat={handleNewChat}
          onSelectSession={handleSelectSession}
          onDeleteSession={deleteSession}
          onRenameSession={renameSession}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          isCollapsed={isSidebarCollapsed}
          currentBoardFen={fen}
        />
      </Box>

      {/* Main Content Area */}
      <Box
        sx={{
          flex: 1,
          p: { xs: 1, sm: 2, md: 3, lg: 4 },
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        <Stack direction={{ xs: "column", lg: "row" }} spacing={{ xs: 2, sm: 3, lg: 4 }}>
        {/* Chessboard Section — gives way (the board is fitted to it) so the
            chat column beside it keeps its minimum (audit 10.12: 180px). */}
        <Box sx={{ flex: { xs: "0 0 auto", lg: "0 1 auto" }, minWidth: 0, width: { xs: "100%", lg: "auto" }, display: "flex", justifyContent: "center" }}>
          <AiChessboardPanel
            coachArrows={coachArrows}
            game={game}
            fen={fen}
            moveSquares={moveSquares}
            setMoveSquares={setMoveSquares}
            engine={engine}
            setFen={setFen}
            setGame={setGame}
            setLlmAnalysisResult={setLlmAnalysisResult}
            setOpeningData={setOpeningData}
            setStockfishAnalysisResult={setStockfishAnalysisResult}
            fetchOpeningData={fetchOpeningData}
            analyzeWithStockfish={analyzeWithStockfish}
            llmLoading={llmLoading}
            stockfishLoading={stockfishLoading}
            stockfishAnalysisResult={stockfishAnalysisResult}
            openingLoading={openingLoading}
            editorMode={editorMode}
            onEditorModeChange={setEditorMode}
            onEditorStateChange={setEditorState}
          />
        </Box>

        {/* 464px: the chat card's padding and mic/send buttons take ~164px, so
            its input stays ≥ 300px wide (the placeholder no longer wraps). */}
        <Box sx={{ flex: 1, minWidth: { xs: 0, lg: 464 }, width: "100%" }}>
          {editorMode && editorState ? (
            <EditorControls
              turn={editorState.turn}
              castling={editorState.castling}
              enPassant={editorState.enPassant}
              pieces={editorState.pieces}
              onTurnChange={editorState.onTurnChange}
              onCastlingChange={editorState.onCastlingChange}
              onEnPassantChange={editorState.onEnPassantChange}
              onPreset={editorState.onPreset}
              onStartingPosition={editorState.onStartingPosition}
              onClearBoard={editorState.onClearBoard}
              onFlipBoard={editorState.onFlipBoard}
              onAnalysisBoard={editorState.onAnalysisBoard}
              onContinueFromHere={editorState.onContinueFromHere}
              onStudy={editorState.onStudy}
              photoPreview={editorState.photoPreview}
              photoLoading={editorState.photoLoading}
              photoError={editorState.photoError}
              onUploadPhoto={editorState.onUploadPhoto}
            />
          ) : (
          <ChessterAnalysisView
            isGameReviewMode={false}
            stockfishAnalysisResult={stockfishAnalysisResult}
            stockfishLoading={stockfishLoading}
            handleEngineLineClick={handleEngineLineClick}
            engineDepth={engineDepth}
            fen={fen}
            engineLines={engineLines}
            engine={engine}
            analyzeWithStockfish={analyzeWithStockfish}
            formatEvaluation={formatEvaluation}
            formatPrincipalVariation={formatPrincipalVariation}
            setEngineDepth={setEngineDepth}
            setEngineLines={setEngineLines}
            openingLoading={openingLoading}
            openingData={openingData}
            lichessOpeningData={lichessOpeningData}
            lichessOpeningLoading={lichessOpeningLoading}
            handleOpeningMoveClick={handleOpeningMoveClick}
            chessdbdata={chessdbdata}
            handleMoveClick={handleMoveClick}
            queueing={queueing}
            error={error}
            loading={loading}
            refetch={refetch}
            requestAnalysis={requestAnalysis}
            legalMoves={legalMoves}
            handleFutureMoveLegalClick={handleFutureMoveLegalClick}
            chatMessages={chatMessages}
            chatInput={chatInput}
            setChatInput={setChatInput}
            sendChatMessage={sendChatMessage}
            chatLoading={chatLoading}
            isStreaming={isStreaming}
            abortChatMessage={abortChatMessage}
            handleChatKeyPress={handleChatKeyPress}
            clearChatHistory={clearChatHistory}
            sessionMode={sessionMode}
            gameReviewTheme={null}
            setSessionMode={setSessionMode}
            llmLoading={llmLoading}
            onGameLoaded={handleGameLoaded}
          />
          )}
        </Box>
      </Stack>
      </Box>
      </Box>
    </Box>
  );
}

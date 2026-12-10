import { Box, Typography, Button, TextField } from "@mui/material";
import { Upload } from 'lucide-react';

interface LoadPGNProp {
    pgnText: string;
    setPgnText: (pgn: string) => void;
    loadPGN: () => void;
    setInputsVisible: (view: boolean) => void;
}

function LoadPGNGame({pgnText, setPgnText, loadPGN, setInputsVisible}: LoadPGNProp) {


  return (
    <Box>
      <Typography
        variant="h6"
        sx={{
          color: 'secondary.main',
          mb: 2,
          display: "flex",
          alignItems: "center",
        }}
      >
        <Upload style={{ marginRight: 8 }} />
        Direct PGN Input
      </Typography>
      <TextField
        multiline
        minRows={4}
        label="Paste PGN Here"
        fullWidth
        value={pgnText}
        onChange={(e) => setPgnText(e.target.value)}
        sx={{
          backgroundColor: 'background.paper',
          borderRadius: 2,
          mb: 2,
          "& .MuiOutlinedInput-root": {
            "& fieldset": {
              borderColor: 'secondary.main',
            },
            "&:hover fieldset": {
              borderColor: 'primary.light',
            },
            "&.Mui-focused fieldset": {
              borderColor: 'primary.light',
            },
          },
        }}
        placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6..."
        slotProps={{
          input: { sx: { color: 'text.primary' } },
          inputLabel: { sx: { color: 'text.secondary' } },
        }}
      />
      <Button
        variant="contained"
        fullWidth
        onClick={() => {
          if (pgnText !== "") {
            loadPGN();
            setInputsVisible(false);
          } else {
            alert("Invalid PGN input!");
          }
        }}
        sx={{
          backgroundColor: 'primary.main',
          "&:hover": { backgroundColor: 'primary.dark' },
          borderRadius: 2,
          py: 1.5,
          textTransform: "none",
          fontSize: "1rem",
        }}
      >
        Load PGN
      </Button>
    </Box>
  );
}

export default LoadPGNGame;

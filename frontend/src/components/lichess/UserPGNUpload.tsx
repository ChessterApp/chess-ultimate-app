import React, { useState } from "react";
import { useTranslations } from "next-intl";
import {
    Button,
    Typography,
    Stack,
    Paper,
    Box,
    Alert
} from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";

interface PGNUploaderProps {
    loadPGN: (pgn: string) => void;
}

const UserPGNUploader: React.FC<PGNUploaderProps> = ({ loadPGN }) => {
    const t = useTranslations("gameImport");
    const [fileName, setFileName] = useState("");
    const [error, setError] = useState("");

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setError(""); // Clear any previous errors

        if (!file.name.endsWith(".pgn")) {
            setError(t("pgn.invalid"));
            return;
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            const content = event.target?.result as string;
            if (content.trim()) {
                setFileName(file.name);
                loadPGN(content);
            } else {
                setError(t("pgn.empty"));
            }
        };

        reader.onerror = () => {
            setError(t("pgn.readError"));
        };

        reader.readAsText(file);
    };

    return (
        <Paper
            elevation={3}
            sx={{
                p: 3,
                backgroundColor: "background.paper",
                color: "text.primary",
            }}
        >
            <Typography
                variant="h6"
                sx={{
                    color: "text.primary",
                    mb: 2,
                    textAlign: "center"
                }}
            >
                {t('pgn.title')}
            </Typography>

            <Typography
                variant="subtitle2"
                sx={{
                    color: "text.secondary",
                    mb: 3,
                    textAlign: "center"
                }}
            >
                {t('pgn.subtitle')}
            </Typography>

            {error && (
                <Alert
                    severity="error"
                    sx={{
                        mb: 2,
                        backgroundColor: "background.paper",
                        color: "text.primary",
                        '& .MuiAlert-icon': {
                            color: "primary.light"
                        }
                    }}
                >
                    {error}
                </Alert>
            )}

            <Stack spacing={2} alignItems="center">
                <Button
                    variant="contained"
                    component="label"
                    startIcon={<UploadFileIcon />}
                    sx={{
                        backgroundColor: "primary.main",
                        color: "text.primary",
                        '&:hover': {
                            backgroundColor: "primary.dark",
                        },
                        minWidth: 200,
                        py: 1.5,
                    }}
                >
                    {t('pgn.choose')}
                    <input
                        type="file"
                        accept=".pgn"
                        hidden
                        onChange={handleFileChange}
                    />
                </Button>

                {fileName && (
                    <Box
                        sx={{
                            p: 2,
                            backgroundColor: "background.paper",
                            borderRadius: 1,
                            borderWidth: 1,
                            borderStyle: "solid",
                            borderColor: "secondary.main",
                            textAlign: "center",
                        }}
                    >
                        <Typography
                            variant="body2"
                            sx={{ color: "text.secondary" }}
                        >
                            {t('pgn.selected')}
                        </Typography>
                        <Typography
                            variant="body1"
                            sx={{
                                color: "secondary.main",
                                fontWeight: "medium"
                            }}
                        >
                            {fileName}
                        </Typography>
                    </Box>
                )}
            </Stack>
        </Paper>
    );
};

export default UserPGNUploader;
